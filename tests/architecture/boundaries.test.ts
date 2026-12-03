import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '../../src');
const checkedDirectories = [
  'core',
  'simulations/debate',
  'simulations/decision',
];

const quotedString = /"(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*'/;
const commentsAndTemplates =
  /`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/;

// Preserve quoted specifiers. Ignore comments and template literals.
const literalsAndComments = new RegExp(
  `(${quotedString.source})|${commentsAndTemplates.source}`,
  'g'
);

const staticReference =
  /^[\t ]*(?:import\b(?:[^'"();=]*?\bfrom)?|export\b(?:\s+type)?\s*(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)\s*from)\s*/;
const importCall =
  /(?<![\w$.])\bimport(?:\s*\(|\s+(?:type\s+)?[\w$]+\s*=\s*require\s*\()\s*/;

// Capture literal specifiers. Skip strings outside module references.
const moduleReferences = new RegExp(
  `${staticReference.source}(${quotedString.source})|${importCall.source}(${quotedString.source})(?=\\s*[,)])|${quotedString.source}`,
  'gm'
);

function boundaryViolations(file: string, source: string): string[] {
  const importer = relative(src, file);
  const [layer, simulation] = importer.split(sep);

  const code = source.replace(literalsAndComments, ' $1 ');
  return Array.from(code.matchAll(moduleReferences)).flatMap(
    ([, staticSpecifier, callSpecifier]) => {
      const specifier = (staticSpecifier ?? callSpecifier)?.slice(1, -1);
      if (
        !specifier ||
        (!specifier.startsWith('.') && !isAbsolute(specifier))
      ) {
        return [];
      }

      const dependency = relative(src, resolve(dirname(file), specifier));
      const [targetLayer, targetSimulation] = dependency.split(sep);
      const crossesSimulations =
        (simulation === 'debate' && targetSimulation === 'decision') ||
        (simulation === 'decision' && targetSimulation === 'debate');

      return targetLayer === 'simulations' &&
        (layer === 'core' || crossesSimulations)
        ? [`${importer} -> ${dependency}`]
        : [];
    }
  );
}

describe('Simulation import boundaries', () => {
  it.each([
    {
      name: 'side-effect import',
      file: ['simulations', 'decision', 'fixture.ts'],
      source: 'import "./nested/../../debate";',
      target: ['simulations', 'debate'],
    },
    {
      name: 'multiline type re-export',
      file: ['simulations', 'debate', 'fixture.ts'],
      source: "export type {\n  ProposalId,\n} from '../decision';",
      target: ['simulations', 'decision'],
    },
    {
      name: 'type import',
      file: ['core', 'simulation', 'fixture.ts'],
      source: "import type { OtherConfig } from '../../simulations/other';",
      target: ['simulations', 'other'],
    },
    {
      name: 'wildcard re-export with a comment',
      file: ['core', 'fixture.ts'],
      source: "export * from /* domain types */ '../simulations/decision';",
      target: ['simulations', 'decision'],
    },
    {
      name: 'dynamic import',
      file: ['core', 'fixture.ts'],
      source: "const decision = import('../simulations/decision');",
      target: ['simulations', 'decision'],
    },
    {
      name: 'import equals',
      file: ['simulations', 'decision', 'fixture.ts'],
      source: 'import debate = require("../debate");',
      target: ['simulations', 'debate'],
    },
  ])('reports a forbidden reference: $name', ({ file, source, target }) => {
    expect(boundaryViolations(join(src, ...file), source)).toEqual([
      `${join(...file)} -> ${join(...target)}`,
    ]);
  });

  it('ignores examples in comments and string literals', () => {
    const source = [
      '/*',
      "import '../simulations/decision';",
      "const decision = import('../simulations/decision');",
      '*/',
      'const example = `',
      "export * from '../simulations/debate';",
      "import debate = require('../simulations/debate');",
      '`;',
      `const text = "import('../simulations/decision')";`,
    ].join('\n');

    expect(boundaryViolations(join(src, 'core', 'fixture.ts'), source)).toEqual(
      []
    );
  });

  it('ignores computed module paths', () => {
    const source =
      "const decision = import('../simulations/decision' + suffix);";

    expect(boundaryViolations(join(src, 'core', 'fixture.ts'), source)).toEqual(
      []
    );
  });

  it('finds no forbidden references in core, debate, or decision', () => {
    const violations = checkedDirectories.flatMap((directory) =>
      readdirSync(join(src, directory), {
        recursive: true,
        withFileTypes: true,
      })
        .filter((entry) => entry.isFile() && /\.[cm]?ts$/.test(entry.name))
        .flatMap((entry) => {
          const file = join(entry.parentPath, entry.name);
          return boundaryViolations(file, readFileSync(file, 'utf8'));
        })
    );

    expect(violations).toEqual([]);
  });
});

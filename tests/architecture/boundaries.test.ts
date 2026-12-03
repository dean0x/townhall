import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';

const src = resolve(import.meta.dirname, '../../src');
const checkedDirectories = [
  'core',
  'simulations/debate',
  'simulations/decision',
];

// Preserve quoted specifiers. Ignore comments and template text between declarations.
const literalsAndComments =
  /("(?:\\[\s\S]|[^"\\\r\n])*"|'(?:\\[\s\S]|[^'\\\r\n])*')|`(?:\\[\s\S]|[^`\\])*`|\/\*[\s\S]*?\*\/|\/\/[^\r\n]*/g;

// Match static imports and re-exports, including multiline declarations.
const moduleReferences =
  /^[\t ]*(?:import\b(?:[^'"();=]*?\bfrom)?|export\b(?:\s+type)?\s*(?:\{[^}]*\}|\*(?:\s+as\s+[\w$]+)?)\s*from)\s*(['"])([^'"\r\n]+)\1/gm;

function boundaryViolations(file: string, source: string): string[] {
  const importer = relative(src, file);
  const [layer, simulation] = importer.split(sep);

  const declarations = source.replace(literalsAndComments, ' $1 ');
  return Array.from(declarations.matchAll(moduleReferences)).flatMap(
    ([, , specifier]) => {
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
      file: ['simulations', 'decision', 'fixture.ts'],
      source: 'import "./nested/../../debate";',
      target: ['simulations', 'debate'],
    },
    {
      file: ['simulations', 'debate', 'fixture.ts'],
      source: "export type {\n  ProposalId,\n} from '../decision';",
      target: ['simulations', 'decision'],
    },
    {
      file: ['core', 'simulation', 'fixture.ts'],
      source: "import type { OtherConfig } from '../../simulations/other';",
      target: ['simulations', 'other'],
    },
    {
      file: ['core', 'fixture.ts'],
      source: "export * from /* domain types */ '../simulations/decision';",
      target: ['simulations', 'decision'],
    },
  ])('reports a forbidden reference from $file', ({ file, source, target }) => {
    expect(boundaryViolations(join(src, ...file), source)).toEqual([
      `${join(...file)} -> ${join(...target)}`,
    ]);
  });

  it('ignores examples in comments and template literals', () => {
    const source = [
      '/*',
      "import '../simulations/decision';",
      '*/',
      'const example = `',
      "export * from '../simulations/debate';",
      '`;',
    ].join('\n');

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

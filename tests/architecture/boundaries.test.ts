import { execFileSync } from 'node:child_process';
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';

const root = resolve(import.meta.dirname, '../..');
const src = join(root, 'src');
const debate = join('simulations', 'debate');
const decision = join('simulations', 'decision');
const boundaryRules = [
  {
    from: 'core',
    forbidden: ['simulations', 'application', 'infrastructure', 'interfaces'],
  },
  { from: 'application', forbidden: ['infrastructure', 'interfaces'] },
  {
    from: 'simulations',
    forbidden: ['application', 'infrastructure', 'interfaces'],
  },
  { from: debate, forbidden: [decision] },
  { from: decision, forbidden: [debate] },
  { from: join('application', 'commands', 'decision'), forbidden: [debate] },
  { from: join('application', 'queries', 'decision'), forbidden: [debate] },
  { from: join('application', 'handlers', 'decision'), forbidden: [debate] },
  { from: join('application', 'events', 'decision'), forbidden: [debate] },
  { from: join('infrastructure', 'storage', 'decision'), forbidden: [debate] },
];

const sourceFiles = readdirSync(src, { recursive: true, withFileTypes: true })
  .filter((entry) => entry.isFile() && /\.[cm]?ts$/.test(entry.name))
  .map((entry) => join(entry.parentPath, entry.name));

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

function isInDirectory(path: string, directory: string): boolean {
  return path === directory || path.startsWith(`${directory}${sep}`);
}

function sourcePath(file: string, specifier: string): string | undefined {
  if (specifier.startsWith('.') || isAbsolute(specifier)) {
    return relative(src, resolve(dirname(file), specifier));
  }
  // The source aliases in tsconfig.json map @<layer>/* to src/<layer>/*.
  if (
    /^@(core|application|infrastructure|interfaces|shared)\//.test(specifier)
  ) {
    return relative(src, resolve(src, specifier.slice(1)));
  }
  return undefined;
}

function boundaryViolations(file: string, source: string): string[] {
  const importer = relative(src, file);
  const forbidden = boundaryRules.flatMap(({ from, forbidden }) =>
    isInDirectory(importer, from) ? forbidden : []
  );
  if (forbidden.length === 0) return [];

  const code = source.replace(literalsAndComments, ' $1 ');
  return Array.from(code.matchAll(moduleReferences)).flatMap(
    ([, staticSpecifier, callSpecifier]) => {
      const specifier = (staticSpecifier ?? callSpecifier)?.slice(1, -1);
      if (!specifier) return [];
      const dependency = sourcePath(file, specifier);
      if (dependency === undefined) return [];
      return forbidden.some((directory) => isInDirectory(dependency, directory))
        ? [`${importer} -> ${dependency}`]
        : [];
    }
  );
}

describe('Source import boundaries', () => {
  it('resolves each configured source alias to its target', () => {
    // Let TypeScript parse the config so comments and trailing commas work.
    const config = execFileSync(
      process.execPath,
      [
        join(root, 'node_modules', 'typescript', 'bin', 'tsc'),
        '--showConfig',
        '--project',
        join(root, 'tsconfig.json'),
      ],
      { encoding: 'utf8', timeout: 4_000 }
    );
    const { compilerOptions } = z
      .object({
        compilerOptions: z.object({
          paths: z.record(z.string(), z.array(z.string())),
        }),
      })
      .parse(JSON.parse(config));
    const probe = 'fixture.ts';

    for (const [alias, targets] of Object.entries(compilerOptions.paths)) {
      const specifier = alias.replace('*', probe);
      expect([sourcePath(join(src, probe), specifier)], alias).toEqual(
        targets.map((target) =>
          relative(src, resolve(root, target.replace('*', probe)))
        )
      );
    }
  });

  it.each(boundaryRules)('scans source files under $from', ({ from }) => {
    expect(
      sourceFiles.some((file) =>
        isInDirectory(dirname(relative(src, file)), from)
      )
    ).toBe(true);
  });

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

  it.each([
    ['core', 'application', '../application'],
    ['core', 'infrastructure', '../infrastructure'],
    ['core', 'interfaces', '../interfaces'],
    ['application', 'infrastructure', '../infrastructure'],
    ['application', 'interfaces', '../interfaces'],
    ['simulations/debate', 'application', '../../application'],
    ['simulations/decision', 'infrastructure', '../../infrastructure'],
    ['simulations/other', 'interfaces', '../../interfaces'],
    ['core', 'application/ports/ILogger', '@application/ports/ILogger'],
    [
      'application/handlers/decision',
      'infrastructure/storage/ObjectStorage',
      '@infrastructure/storage/ObjectStorage',
    ],
    [
      'application/handlers/decision',
      'interfaces/cli/TownhallCLI',
      '@interfaces/cli/TownhallCLI',
    ],
    [
      'application/commands/decision',
      'simulations/debate',
      '../../../simulations/debate',
    ],
    [
      'application/queries/decision',
      'simulations/debate',
      '../../../simulations/debate',
    ],
    [
      'application/handlers/decision',
      'simulations/debate',
      '../../../simulations/debate',
    ],
    [
      'application/events/decision',
      'simulations/debate',
      '../../../simulations/debate',
    ],
    [
      'infrastructure/storage/decision',
      'simulations/debate',
      '../../../simulations/debate',
    ],
  ])('reports a reference from %s to %s', (directory, target, specifier) => {
    const file = join(directory, 'fixture.ts');
    expect(
      boundaryViolations(join(src, file), `import '${specifier}';`)
    ).toEqual([`${file} -> ${join(target)}`]);
  });

  it('reports a forbidden reference in the registry too', () => {
    const file = join('core', 'simulation', 'SimulationTypeRegistry.ts');
    expect(
      boundaryViolations(
        join(src, file),
        "import '../../simulations/decision';"
      )
    ).toEqual([`${file} -> ${join('simulations', 'decision')}`]);
  });

  it.each([
    ['core', '../shared'],
    ['simulations/debate', '../../core'],
    ['simulations/decision', '../../shared'],
    ['simulations/debate', '../decision-v2'],
    ['application/handlers/decision', '../../../simulations/decision'],
    ['application/handlers', '../../simulations/debate'],
    [
      'infrastructure/storage/decision',
      '../../../application/commands/decision',
    ],
    ['interfaces/cli', '../../core'],
    ['interfaces/cli', '../../application'],
    ['interfaces/cli', '../../infrastructure'],
    ['interfaces/cli', '../../simulations/debate'],
    ['interfaces/cli', '../../simulations/decision'],
  ])('allows a reference from %s to %s', (directory, specifier) => {
    expect(
      boundaryViolations(
        join(src, directory, 'fixture.ts'),
        `import '${specifier}';`
      )
    ).toEqual([]);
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

  it('finds no forbidden references in the source tree', () => {
    const violations = sourceFiles.flatMap((file) =>
      boundaryViolations(file, readFileSync(file, 'utf8'))
    );

    expect(violations).toEqual([]);
  });
});

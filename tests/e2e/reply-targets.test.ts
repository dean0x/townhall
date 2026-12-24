/**
 * E2E tests for replies: a rebuttal or a concession keeps its target.
 * Each test runs dist/index.js in its own scratch folder.
 */

import { spawnSync } from 'node:child_process';
import {
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';

const cliPath = join(process.cwd(), 'dist/index.js');
const alice = 'f05482e4-324d-4b50-8be3-a49f870cd968';
const bob = 'abf26ec4-e1aa-4ce0-97b4-819fa76874cd';

const storedObject = z.looseObject({
  data: z.record(z.string(), z.unknown()),
});
const historyJson = z.object({
  arguments: z.array(z.object({ id: z.string(), sequenceNumber: z.number() })),
  relationships: z
    .array(z.object({ fromId: z.string(), toId: z.string(), type: z.string() }))
    .optional(),
});

describe('Reply targets through the CLI', () => {
  let cwd: string;
  let argumentsDir: string;

  function run(...args: string[]): { stdout: string; stderr: string } {
    const { status, stdout, stderr } = spawnSync(
      process.execPath,
      [cliPath, ...args],
      { cwd, encoding: 'utf8', timeout: 10_000, killSignal: 'SIGKILL' }
    );
    expect(status, stderr).toBe(0);
    return { stdout, stderr };
  }

  function fail(...args: string[]): string {
    const { status, stderr } = spawnSync(process.execPath, [cliPath, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      killSignal: 'SIGKILL',
    });
    expect(status).toBe(1);
    return stderr;
  }

  /** Run a command that stores one argument. Return the ID on disk. */
  function store(...args: string[]): string {
    const before = new Set(readdirSync(argumentsDir));
    run(...args);
    const added = readdirSync(argumentsDir).filter((file) => !before.has(file));
    const [file] = added;
    assert(added.length === 1 && file !== undefined, 'Expected one new object');
    return file.replace('.json', '');
  }

  function argue(agent: string, conclusion: string): string {
    return store(
      ...['argument', '--agent', agent, '--type', 'deductive'],
      ...['--premise', 'First premise', '--premise', 'Second premise'],
      ...['--conclusion', conclusion]
    );
  }

  function rebut(agent: string, target: string): string {
    return store(
      ...['rebuttal', '--target', target, '--agent', agent],
      ...['--type', 'logical', '--argument-type', 'deductive'],
      ...['--premise', 'Third premise', '--premise', 'Fourth premise'],
      ...['--conclusion', 'No', '--summary', 'A rebuttal']
    );
  }

  function concede(agent: string, target: string): string {
    return store(
      ...['concede', '--target', target, '--agent', agent],
      ...['--reason', 'convinced', '--acknowledgement', 'A good point']
    );
  }

  /** Rewrite a stored reply as releases before 0.3.2 stored it. */
  function removeTarget(id: string): void {
    const path = join(argumentsDir, `${id}.json`);
    const object = storedObject.parse(JSON.parse(readFileSync(path, 'utf8')));
    const {
      targetArgumentId: _target,
      rebuttalType: _rebuttalType,
      concessionType: _concessionType,
      explanation: _explanation,
      ...data
    } = object.data;
    writeFileSync(path, JSON.stringify({ ...object, data }));
  }

  /** The tree lines of `log --graph`, without the two header lines. */
  function graph(...options: string[]): string[] {
    const { stdout } = run('log', '--graph', ...options);
    return stdout.trimEnd().split('\n').slice(3);
  }

  const short = (id: string) => id.slice(0, 7);

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'townhall-replies-'));
    argumentsDir = join(cwd, '.townhall/objects/arguments');
    run('init');
    for (const [name, id] of [
      ['Alice', alice],
      ['Bob', bob],
    ]) {
      writeFileSync(
        join(cwd, '.townhall/agents', `${name}.md`),
        `---\nid: ${id}\nname: ${name}\ntype: llm\ncapabilities: [debate]\n---\nAgent.\n`
      );
    }
    run('debate', 'Should tests come first?');
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('shows each reply below its target in log --graph', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, short(root));
    const concession = concede(alice, rebuttal);
    const other = argue(bob, 'Maybe');

    expect(graph()).toEqual([
      `${short(root)} (Alice: deductive)`,
      `  └── ${short(rebuttal)} (Bob: deductive)`,
      `    └── ${short(concession)} (Alice: deductive)`,
      `${short(other)} (Bob: deductive)`,
    ]);
  });

  it('keeps the order and the targets in log --json', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    const concession = concede(bob, root);

    const { stdout } = run('log', '--graph', '--json');
    const history = historyJson.parse(JSON.parse(stdout));

    expect(history.arguments).toEqual([
      { id: root, sequenceNumber: 1 },
      { id: rebuttal, sequenceNumber: 2 },
      { id: concession, sequenceNumber: 3 },
    ]);
    expect(history.relationships).toEqual([
      { fromId: rebuttal, toId: root, type: 'rebuts' },
      { fromId: concession, toId: root, type: 'concedes_to' },
    ]);
  });

  it('shows a reply at the top level when a filter hides its target', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);

    expect(graph('--agent', bob)).toEqual([
      `${short(rebuttal)} (Bob: deductive)`,
    ]);
  });

  it('includes rebuttals and concessions in trace', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    const nested = concede(alice, rebuttal);
    const concession = concede(bob, root);

    const { stdout } = run('trace', root);

    expect(stdout).toContain('Total arguments: 4 | Max depth: 2');
    for (const id of [root, rebuttal, nested, concession]) {
      expect(stdout).toContain(`[${short(id)}]`);
    }
  });

  it('stops trace at --depth', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    const nested = concede(alice, rebuttal);

    const { stdout } = run('trace', root, '--depth', '1');

    expect(stdout).toContain('Total arguments: 2 | Max depth: 1');
    expect(stdout).toContain(`[${short(rebuttal)}]`);
    expect(stdout).not.toContain(`[${short(nested)}]`);
  });

  it.each(['0', '101', '1.5', 'abc'])('refuses trace --depth %s', (depth) => {
    const root = argue(alice, 'Yes');

    expect(fail('trace', root, '--depth', depth)).toContain(
      'Depth must be a whole number from 1 to 100'
    );
  });

  it('refuses a concession to an argument of another debate', () => {
    const root = argue(alice, 'Yes');
    run('debate', 'A second topic');

    expect(
      fail(
        ...['concede', '--target', root, '--agent', bob],
        ...['--reason', 'convinced']
      )
    ).toContain('Concession must target argument in same simulation');
    expect(readdirSync(argumentsDir)).toEqual([`${root}.json`]);
  });

  it.each([
    ['rebuttal', rebut],
    ['concession', concede],
  ])('accepts the ID of a %s from log in show and --target', (_name, reply) => {
    const root = argue(alice, 'Yes');
    const stored = reply(bob, root);

    const logged = /^2\. \[([a-f0-9]{7})\]/m.exec(run('log').stdout)?.[1];
    assert(logged !== undefined, 'No second entry in log');

    expect(run('show', logged).stdout).toContain(`Full ID: ${stored}`);
    const answer = rebut(alice, logged);
    expect(run('show', logged).stdout).toContain(
      `Rebuttals (1):\n    - ${answer}`
    );
  });

  it.each([
    ['full', (id: string) => id],
    ['short', short],
  ])('lists the replies by kind in show with a %s ID', (_name, format) => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    const concession = concede(bob, root);

    const { stdout } = run('show', format(root));

    expect(stdout).toContain(`Rebuttals (1):\n    - ${rebuttal}`);
    expect(stdout).toContain(`Concessions (1):\n    - ${concession}`);
  });

  it('loads old replies that have no target, with the stored ID', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    const concession = concede(bob, root);
    removeTarget(rebuttal);
    removeTarget(concession);

    expect(graph()).toEqual([
      `${short(root)} (Alice: deductive)`,
      `${short(rebuttal)} (Bob: deductive)`,
      `${short(concession)} (Bob: deductive)`,
    ]);
    expect(run('show', rebuttal).stdout).toContain(`Full ID: ${rebuttal}`);
  });

  it('puts a new reply below an old reply that has no target', () => {
    const root = argue(alice, 'Yes');
    const rebuttal = rebut(bob, root);
    removeTarget(rebuttal);
    const concession = concede(alice, rebuttal);

    expect(graph()).toEqual([
      `${short(root)} (Alice: deductive)`,
      `${short(rebuttal)} (Bob: deductive)`,
      `  └── ${short(concession)} (Alice: deductive)`,
    ]);
  });
});

describe('Log lines of the CLI', () => {
  let cwd: string;

  const run = (...args: string[]) =>
    spawnSync(process.execPath, [cliPath, ...args], {
      cwd,
      encoding: 'utf8',
      timeout: 10_000,
      killSignal: 'SIGKILL',
    });

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'townhall-log-lines-'));
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('prints only the result by default', () => {
    expect(run('init').stderr).toBe('');
    const { stdout, stderr } = run('debate', 'Quiet?');

    expect(stderr).toBe('');
    expect(stdout).toMatch(/^✓ Debate simulation started\n/);
    expect(stdout).not.toContain('"level"');
  });

  it.each([
    ['before', ['--debug', 'debate', 'Loud?']],
    ['after', ['debate', 'Loud?', '--debug']],
  ])(
    'prints log lines to stderr with --debug %s the command',
    (_name, args) => {
      run('init');
      const { stdout, stderr } = run(...args);

      expect(stderr).toContain('"level":"info"');
      expect(stdout).toMatch(/^✓ Debate simulation started\n/);
      expect(stdout).not.toContain('"level"');
    }
  );
});

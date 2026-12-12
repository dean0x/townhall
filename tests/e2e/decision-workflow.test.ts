import { execSync } from 'node:child_process';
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
import { ObjectStorage } from '../../src/infrastructure/storage/ObjectStorage';
import { expectOk } from '../helpers/result-assertions';

const cliPath = join(process.cwd(), 'dist/index.js');
const agents = {
  ada: 'f05482e4-324d-4b50-8be3-a49f870cd968',
  bea: 'abf26ec4-e1aa-4ce0-97b4-819fa76874cd',
  cy: 'd9428888-122b-4d77-8d4d-000000000002',
};

function readId(stdout: string): string {
  const id = /^ {2}ID: ([a-f0-9]{64})$/m.exec(stdout)?.[1];
  assert(id, `No ID in output:\n${stdout}`);
  return id;
}

function snapshot(path: string) {
  return Object.fromEntries(
    readdirSync(path, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map(({ parentPath, name }) => {
        const file = join(parentPath, name);
        return [file, readFileSync(file)];
      })
  );
}

describe('Decision CLI workflow', () => {
  let cwd: string;
  let store: string;

  function run(args: string[], expectedError?: string): string {
    const command = [process.execPath, cliPath, ...args]
      .map((arg) => `'${arg.replaceAll("'", "'\\''")}'`)
      .join(' ');
    let stdout: string;
    try {
      stdout = execSync(command, {
        cwd,
        encoding: 'utf8',
        timeout: 5_000,
        stdio: ['ignore', 'pipe', 'pipe'],
      });
    } catch (error) {
      if (
        expectedError === undefined ||
        !(error instanceof Error) ||
        !('status' in error) ||
        typeof error.status !== 'number' ||
        error.status === 0 ||
        !('stderr' in error)
      ) {
        throw error;
      }
      expect(error.stderr).toContain(expectedError);
      return '';
    }
    expect(expectedError, stdout).toBeUndefined();
    return stdout;
  }

  function propose(agent: string, title: string): string {
    return readId(
      run([
        'propose',
        '--agent',
        agent,
        '--title',
        title,
        '--content',
        'Use the north lot.',
      ])
    );
  }

  beforeEach(() => {
    cwd = mkdtempSync(join(tmpdir(), 'townhall-decision-cli-'));
    store = join(cwd, '.townhall');
    run(['init']);
    for (const [name, id] of Object.entries(agents)) {
      writeFileSync(
        join(store, 'agents', `${id}.md`),
        `---\nid: ${id}\nname: ${name}\ntype: human\ncapabilities: [analysis]\n---\nTest participant.\n`
      );
    }
  });

  afterEach(() => {
    rmSync(cwd, { recursive: true, force: true });
  });

  it('records a winner and shows it after checkout', async () => {
    const topic = 'Choose a park improvement';
    const title = 'Plant trees';
    const decisionId = readId(run(['decision', topic, '--min-proposals', '3']));
    const winner = propose(agents.ada, title);
    const winnerRef = winner.slice(0, 7);
    const path = propose(agents.bea, 'Build a path').slice(0, 7);
    propose(agents.cy, 'Add a bench');

    const evaluation = readId(
      run([
        'evaluate',
        '--agent',
        agents.bea,
        '--proposal',
        winnerRef,
        '--sentiment',
        'supportive',
        '--content',
        'This adds shade.',
      ])
    ).slice(0, 7);
    const objection = readId(
      run([
        'object',
        '--agent',
        agents.cy,
        '--proposal',
        winnerRef,
        '--severity',
        'blocking',
        '--content',
        'The trees need water.',
      ])
    ).slice(0, 7);
    run([
      'resolve',
      '--agent',
      agents.cy,
      '--objection',
      objection,
      '--note',
      'Use the water line.',
    ]);
    run([
      'approve',
      '--agent',
      agents.ada,
      '--proposal',
      winnerRef,
      '--proposal',
      path,
    ]);
    run(['approve', '--agent', agents.bea, '--proposal', winnerRef]);

    expect(run(['status'])).toContain(`  Topic: ${topic}`);
    const log = run(['log']);
    expect(log.match(/^\[[a-f0-9]{7}\] proposal:/gm)).toHaveLength(3);
    expect(log.match(/^\[[a-f0-9]{7}\] evaluation:/gm)).toEqual([
      `[${evaluation}] evaluation:`,
    ]);
    expect(log.match(/^\[[a-f0-9]{7}\] objection:/gm)).toEqual([
      `[${objection}] objection:`,
    ]);
    expect(run(['decide', '--agent', agents.ada])).toContain(
      `${title} (${winnerRef}) — 2/3 approvals`
    );
    const stored = expectOk(
      await new ObjectStorage(store).retrieve('simulations', decisionId)
    );
    expect(stored.data).toMatchObject({
      winningProposalId: winner,
      decidedBy: agents.ada,
    });

    run(['checkout', decisionId]);
    const status = run(['status']);
    expect(status).toContain('  Status: decided');
    expect(status).toContain(`  Winning proposal: ${winnerRef}`);
  });

  it('rejects invalid references and leaves the store unchanged', async () => {
    const storage = new ObjectStorage(store);
    run(['decision', 'Other decision']);
    const foreign = propose(agents.ada, 'Add a playground');
    const id = readId(
      run(['decision', 'Active decision', '--min-proposals', '3'])
    );
    const proposal = propose(agents.ada, 'Plant trees');
    const prefix = proposal.slice(0, 7);
    const { data } = expectOk(await storage.retrieve('simulations', id));
    // Put two IDs with the same prefix in the list. The CLI must reject before it reads a record.
    const collision = `${proposal.slice(0, -1)}${proposal.endsWith('0') ? '1' : '0'}`;
    expectOk(
      await storage.store('simulations', {
        ...data,
        proposalIds: [proposal, collision],
      })
    );

    const before = snapshot(store);
    for (const [agent, ref, error] of [
      ['not-a-uuid', proposal, 'Invalid UUID format for AgentId'],
      [
        agents.ada,
        prefix.slice(0, 6),
        'Invalid short hash format for ProposalId',
      ],
      [agents.ada, prefix, 'Ambiguous ProposalId prefix'],
      [
        agents.ada,
        foreign,
        `ProposalId with identifier '${foreign}' not found`,
      ],
    ] satisfies [string, string, string][]) {
      run(
        [
          'evaluate',
          '--agent',
          agent,
          '--proposal',
          ref,
          '--sentiment',
          'neutral',
          '--content',
          'Review the plan.',
        ],
        error
      );
      expect(snapshot(store)).toEqual(before);
    }
  });

  it('lists each decision write command in top-level help', () => {
    const help = run(['--help']);
    for (const name of [
      'propose',
      'evaluate',
      'object',
      'resolve',
      'approve',
      'decide',
    ]) {
      expect(help).toContain(`\n  ${name} [options]`);
    }
  });
});

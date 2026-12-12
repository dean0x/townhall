import { spawnSync } from 'node:child_process';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, assert, beforeEach, expect, it } from 'vitest';
import { FileDecisionRepository } from '../../src/infrastructure/storage/decision/FileDecisionRepository';
import { FileSimulationRepository } from '../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../src/infrastructure/storage/ObjectStorage';
import { expectOk } from '../helpers/result-assertions';

const cli = resolve(import.meta.dirname, '../../dist/index.js');
const agentId = 'f05482e4-324d-4b50-8be3-a49f870cd968';
const argument = [
  'argument',
  '--agent',
  agentId,
  '--type',
  'deductive',
  '--premise',
  'The park has two entrances.',
  'The north entrance has a ramp.',
  '--conclusion',
  'Open the north entrance.',
];
const propose = [
  'propose',
  '--agent',
  agentId,
  '--title',
  'North lot',
  '--content',
  'Use the lot next to the main road.',
];
let cwd: string | undefined;

function run(args: readonly string[], status = 0) {
  assert(cwd, 'Set up a temporary workspace before running the CLI');
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 5_000,
  });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(status);
  return result;
}

function readId(stdout: string): string {
  const id = /^ {2}ID: ([a-f0-9]{64})$/m.exec(stdout)?.[1];
  assert(id, `No ID in output:\n${stdout}`);
  return id;
}

function expectTypeMismatch(args: readonly string[], activeType: string) {
  const { stderr } = run(args, 1);
  expect(stderr).toContain('"name":"SimulationTypeMismatchError"');
  expect(stderr).toContain(
    `Error: Active simulation is a ${activeType}. Run checkout.`
  );
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'townhall-multi-simulation-'));
  run(['init']);
  await writeFile(
    join(cwd, '.townhall', 'agents', `${agentId}.md`),
    `---\nid: ${agentId}\nname: Ada\ntype: human\ncapabilities: [analysis]\n---\nTest participant.\n`
  );
});

afterEach(async () => {
  if (cwd !== undefined) await rm(cwd, { recursive: true, force: true });
  cwd = undefined;
});

it('routes actions after checkout and refuses each action on the other type', async () => {
  assert(cwd);
  const store = join(cwd, '.townhall');
  const storage = new ObjectStorage(store);
  const debates = new FileSimulationRepository(storage, store);
  const decisions = new FileDecisionRepository(storage, store);
  const debateId = readId(run(['debate', 'Park access rules']).stdout);
  expect(expectOk(await debates.getActive()).id).toBe(debateId);
  const decisionId = readId(
    run(['decision', 'Choose a site for the park']).stdout
  );
  expect(expectOk(await decisions.getActive()).id).toBe(decisionId);

  run(['checkout', debateId]);
  expectTypeMismatch(propose, 'debate');
  const { stdout } = run(argument);
  const debateAfterArgument = expectOk(await debates.findById(debateId));
  expect(debateAfterArgument.argumentIds).toHaveLength(1);
  expect(stdout).toContain(
    `ID: ${debateAfterArgument.argumentIds[0]?.slice(0, 12)}...`
  );
  expect(expectOk(await decisions.findById(decisionId)).proposalIds).toEqual(
    []
  );

  run(['checkout', decisionId]);
  expectTypeMismatch(argument, 'decision');
  const proposalId = readId(run(propose).stdout);
  expect(expectOk(await decisions.findById(decisionId)).proposalIds).toEqual([
    proposalId,
  ]);
  expect(expectOk(await debates.findById(debateId)).argumentIds).toEqual(
    debateAfterArgument.argumentIds
  );
});

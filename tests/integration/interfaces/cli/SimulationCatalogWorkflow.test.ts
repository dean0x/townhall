import { spawnSync } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { FileDecisionRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRepository';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { DebateSimulation } from '../../../../src/simulations/debate';
import { DecisionSimulation } from '../../../../src/simulations/decision';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectOk } from '../../../helpers/result-assertions';

const cli = resolve(import.meta.dirname, '../../../../dist/index.js');
const params = {
  createdAt: expectOk(
    TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
  ),
  cryptoService: new MockCryptoService(),
};
const debate = expectOk(
  DebateSimulation.create({ ...params, topic: 'Park rules' })
);
const decision = expectOk(
  DecisionSimulation.create({ ...params, topic: 'Park design' })
);

let cwd: string;
let basePath: string;

function run(...args: string[]) {
  const result = spawnSync(process.execPath, [cli, ...args], {
    cwd,
    encoding: 'utf8',
    timeout: 5000,
  });
  expect(result.error).toBeUndefined();
  return result;
}

async function damageDecision() {
  await writeFile(
    join(basePath, 'objects', 'simulations', `${decision.id}.json`),
    '{'
  );
}

beforeEach(async () => {
  cwd = await mkdtemp(join(tmpdir(), 'townhall-cli-catalog-'));
  basePath = join(cwd, '.townhall');
  const storage = new ObjectStorage(basePath);
  const debates = new FileSimulationRepository(storage, basePath);
  expectOk(await debates.save(debate));
  expectOk(
    await new FileDecisionRepository(storage, basePath).create(decision)
  );
  expectOk(await debates.setActive(debate.id));
});

afterEach(async () => rm(cwd, { recursive: true, force: true }));

describe('Simulation catalog CLI', () => {
  it('lists both types and switches to a decision and back to a debate', () => {
    const list = run('list');
    expect(list.status).toBe(0);
    expect(list.stdout).toContain('Type: debate');
    expect(list.stdout).toContain('Type: decision');
    expect(list.stdout).toContain(debate.topic);
    expect(list.stdout).toContain(decision.topic);

    const checkout = run('checkout', decision.id);
    expect(checkout.status).toBe(0);
    expect(checkout.stdout).toContain(decision.topic);
    const active = run('status');
    expect(active.status).toBe(0);
    expect(active.stdout).toContain('Phase: proposal_submission');
    expect(active.stdout).toContain('Open blocking objections: 0');
    expect(active.stdout).toContain('0 ballots of 0 participants');
    expect(run('list').stdout).toContain(`* ⚪ ${decision.id}`);

    expect(run('checkout', debate.id).status).toBe(0);
    expect(run('status').stdout).toContain(`  Topic: ${debate.topic}`);
  });

  it('keeps HEAD on the debate when checkout cannot read the decision', async () => {
    await damageDecision();

    expect(run('checkout', decision.id).status).toBe(1);
    expect(await readFile(join(basePath, 'refs', 'HEAD'), 'utf8')).toBe(
      debate.id
    );
  });

  it('lists the debate and reports the damaged decision with exit code 1', async () => {
    await damageDecision();

    const list = run('list');
    expect(list.status).toBe(1);
    expect(list.stdout).toContain(debate.topic);
    expect(
      list.stderr.split('\n').filter((line) => line.includes(decision.id))
    ).toHaveLength(1);
  });

  it('exits with code 1 when the active record is damaged', async () => {
    await writeFile(join(basePath, 'refs', 'HEAD'), decision.id);
    await damageDecision();

    const status = run('status');
    expect(status.status).toBe(1);
    expect(status.stderr).toContain('Storage error:');
    expect(status.stdout).not.toContain('No simulation checked out');
  });
});

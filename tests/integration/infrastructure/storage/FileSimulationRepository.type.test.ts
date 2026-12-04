import {
  mkdir,
  mkdtemp,
  readFile,
  rm,
  unlink,
  writeFile,
} from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { VoteToCloseHandler } from '../../../../src/application/handlers/VoteToCloseHandler';
import { Agent } from '../../../../src/core/entities/Agent';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { StructuredLogger } from '../../../../src/infrastructure/logging/StructuredLogger';
import { FileAgentRepository } from '../../../../src/infrastructure/storage/FileAgentRepository';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { SystemTimestampService } from '../../../../src/infrastructure/time/SystemTimestampService';
import {
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import {
  DebateSimulation,
  VoteCalculator,
} from '../../../../src/simulations/debate';
import { DEFAULT_DECISION_CONFIG } from '../../../../src/simulations/decision/DecisionSimulationConfig';
import { DECISION_STATUSES } from '../../../../src/simulations/decision/value-objects/DecisionStatus';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
const agentId = expectOk(
  AgentIdGenerator.fromString('d9428888-122b-4d77-8d4d-ea239a7e14e8')
);
const createdAt = '2024-01-15T10:00:00.000Z';
const legacyDebate = {
  id,
  topic: 'Choose a park design',
  createdAt,
  status: 'voting',
  participantIds: [agentId],
  argumentIds: [],
  votesToClose: [],
};
// Include debate fields to show that only the type distinguishes the read paths.
const decision = {
  ...legacyDebate,
  type: 'decision',
  config: DEFAULT_DECISION_CONFIG,
  proposalIds: ['b'.repeat(64), 'c'.repeat(64)],
  evaluationIds: [],
  objections: [],
  resolutions: [],
  ballots: [],
  winningProposalId: null,
  decidedBy: null,
};

describe('FileSimulationRepository stored types', () => {
  let basePath: string;
  let storage: ObjectStorage;
  let repository: FileSimulationRepository;

  beforeEach(async () => {
    basePath = await mkdtemp(join(tmpdir(), 'townhall-stored-type-'));
    storage = new ObjectStorage(basePath);
    repository = new FileSimulationRepository(storage, basePath);
  });

  afterEach(async () => {
    await rm(basePath, { recursive: true, force: true });
  });

  it.each(DECISION_STATUSES)(
    'rejects a decision with status %s on both debate read paths',
    async (status) => {
      expectOk(await storage.store('simulations', { ...decision, status }));
      expectOk(await repository.switchActive(id));

      for (const result of [
        await repository.getActive(),
        await repository.findById(id),
      ]) {
        expect(expectErr(result)).toBeInstanceOf(SimulationTypeMismatchError);
      }
    }
  );

  it('leaves an active decision unchanged after a debate vote command', async () => {
    expectOk(await storage.store('simulations', decision));
    expectOk(await repository.switchActive(id));
    const agents = new FileAgentRepository(new StructuredLogger(), basePath);
    const agent = expectOk(
      Agent.create({
        id: agentId,
        name: 'Test agent',
        type: 'human',
        capabilities: ['debate'],
        description: 'Test voter',
        filePath: join(basePath, 'agents', `${agentId}.md`),
      })
    );
    expectOk(await agents.saveToFile(agent));
    const handler = new VoteToCloseHandler(
      repository,
      agents,
      new VoteCalculator(),
      new SystemTimestampService()
    );
    const recordPath = join(basePath, 'objects', 'simulations', `${id}.json`);
    const before = await readFile(recordPath);

    const result = await handler.handle({ agentId, vote: false });

    expect(await readFile(recordPath)).toEqual(before);
    expect(expectErr(result)).toBeInstanceOf(SimulationTypeMismatchError);
  });

  it('returns a storage error for an invalid decision reference ID', async () => {
    expectOk(
      await storage.store('simulations', { ...decision, proposalIds: ['abc'] })
    );
    expectOk(await repository.switchActive(id));

    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      StorageError
    );
  });

  it('loads an untyped debate record from disk without a conversion step', async () => {
    expectOk(await storage.store('simulations', legacyDebate));
    expectOk(await repository.switchActive(id));

    const simulation = expectOk(await repository.getActive());

    expect(simulation).toBeInstanceOf(DebateSimulation);
    expect(simulation).toMatchObject(legacyDebate);
  });

  it('preserves a valid stored vote and rejects invalid voter IDs and dates', async () => {
    const vote = { agentId, timestamp: createdAt, vote: true, reason: 'Done' };
    expectOk(
      await storage.store('simulations', {
        ...legacyDebate,
        votesToClose: [vote],
      })
    );
    expect(expectOk(await repository.findById(id)).votesToClose).toEqual([
      vote,
    ]);
    for (const invalidVote of [
      { ...vote, agentId: 'unknown' },
      { ...vote, timestamp: 'unknown' },
    ]) {
      expectOk(
        await storage.store('simulations', {
          ...legacyDebate,
          votesToClose: [invalidVote],
        })
      );
      expect(expectErr(await repository.findById(id))).toBeInstanceOf(
        StorageError
      );
    }
  });

  it('lists debates without treating a stored decision as a bad record', async () => {
    const other = 'b'.repeat(64);
    expectOk(await storage.store('simulations', { ...decision, id: other }));
    expectOk(await storage.store('simulations', legacyDebate));
    expect(
      expectOk(await repository.listAll()).map((debate) => debate.id)
    ).toEqual([id]);
  });

  it('lists debates when a stray file name is not a storage ID', async () => {
    expectOk(await storage.store('simulations', legacyDebate));
    const stray = join(basePath, 'objects', 'simulations', `${id} copy.json`);
    await writeFile(stray, '{');

    const result = await repository.listAll();

    expect(result.isOk() && result.value.map((debate) => debate.id)).toEqual([
      id,
    ]);
  });

  it('lists the other debates when a record disappears after enumeration', async () => {
    const other = 'b'.repeat(64);
    expectOk(await storage.store('simulations', legacyDebate));
    expectOk(
      await storage.store('simulations', { ...legacyDebate, id: other })
    );
    const list = storage.list.bind(storage);
    const gone = join(basePath, 'objects', 'simulations', `${other}.json`);
    vi.spyOn(storage, 'list').mockImplementationOnce(async (type) => {
      const result = await list(type);
      await unlink(gone);
      return result;
    });

    const result = await repository.listAll();

    expect(result.isOk() && result.value.map((debate) => debate.id)).toEqual([
      id,
    ]);
  });

  it('returns a storage error for damaged JSON at a valid ID', async () => {
    const other = 'b'.repeat(64);
    expectOk(await storage.store('simulations', legacyDebate));
    await writeFile(
      join(basePath, 'objects', 'simulations', `${other}.json`),
      '{'
    );

    expect(expectErr(await repository.listAll())).toBeInstanceOf(StorageError);
  });

  it('returns a storage error for a record with an unknown type', async () => {
    expectOk(await storage.store('simulations', legacyDebate));
    expectOk(
      await storage.store('simulations', {
        ...legacyDebate,
        id: 'b'.repeat(64),
        type: 'unknown',
      })
    );

    expect(expectErr(await repository.listAll())).toBeInstanceOf(StorageError);
  });

  it('returns a load error for a debate topic with a control character', async () => {
    expectOk(
      await storage.store('simulations', {
        ...legacyDebate,
        topic: 'Park\ndesign',
      })
    );

    expect(await repository.findById(id)).toMatchObject({
      error: {
        name: 'StorageError',
        message: expect.stringContaining(
          'Topic must not contain control characters'
        ),
      },
    });
  });

  it('distinguishes a malformed requested ID from an unreadable record', async () => {
    const file = join(basePath, 'objects', 'simulations', `${id}.json`);
    await mkdir(file, { recursive: true });

    expect(expectErr(await repository.findById(id))).toBeInstanceOf(
      StorageError
    );
    expect(
      expectErr(await repository.findById('non-existent-simulation-id'))
    ).toBeInstanceOf(NotFoundError);
  });

  it('returns NotFound only for an absent active record', async () => {
    const refs = join(basePath, 'refs');
    await mkdir(refs);
    await writeFile(join(refs, 'HEAD'), id);
    expect(expectErr(await repository.getActive())).toBeInstanceOf(
      NotFoundError
    );

    expectOk(await storage.store('simulations', legacyDebate));
    const file = join(basePath, 'objects', 'simulations', `${id}.json`);
    const record = expectOk(await storage.retrieve('simulations', id));
    for (const content of [
      '{',
      'null',
      JSON.stringify({ ...record, id: 'b'.repeat(64) }),
      JSON.stringify({
        ...record,
        data: { ...legacyDebate, id: 'b'.repeat(64) },
      }),
    ]) {
      await writeFile(file, content);
      expect(expectErr(await repository.getActive())).toBeInstanceOf(
        StorageError
      );
      expect(expectErr(await repository.listAll())).toBeInstanceOf(
        StorageError
      );
    }
  });

  it('writes the debate type to disk', async () => {
    const simulation = expectOk(
      DebateSimulation.create({
        topic: 'Choose a park design',
        createdAt,
        cryptoService: new MockCryptoService(),
      })
    );

    expectOk(await repository.save(simulation));

    const saved = expectOk(
      await storage.retrieve('simulations', simulation.id)
    );
    expect(saved.data).toHaveProperty('type', 'debate');
  });
});

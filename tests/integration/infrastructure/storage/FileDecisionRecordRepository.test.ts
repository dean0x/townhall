import { mkdtemp, readdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { FileDecisionRecordRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRecordRepository';
import {
  evaluationRecordCodec,
  objectionRecordCodec,
  proposalRecordCodec,
} from '../../../../src/infrastructure/storage/decision/schemas';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { ConflictError, NotFoundError } from '../../../../src/shared/errors';
import {
  Evaluation,
  EvaluationSentiment,
  Objection,
  ObjectionSeverity,
  Proposal,
} from '../../../../src/simulations/decision/entities';
import { ProposalIdGenerator } from '../../../../src/simulations/decision/value-objects/ProposalId';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const crypto = new MockCryptoService();
const fields = {
  simulationId: expectOk(SimulationIdGenerator.fromHash('a'.repeat(64))),
  agentId: expectOk(
    AgentIdGenerator.fromString('d9428888-122b-4d77-8d4d-ea239a7e14e8')
  ),
  timestamp: expectOk(
    TimestampGenerator.fromString('2024-01-15T10:00:00.000Z')
  ),
  textContent: 'Start with one site.\n\tReview after one month.',
};
const proposal = expectOk(
  Proposal.create(
    { ...fields, title: 'Pilot program', category: 'Planning' },
    crypto
  )
);
const target = { ...fields, targetProposalId: proposal.id };
const evaluation = expectOk(
  Evaluation.create(
    { ...target, sentiment: EvaluationSentiment.SUPPORTIVE },
    crypto
  )
);
const objection = expectOk(
  Objection.create({ ...target, severity: ObjectionSeverity.BLOCKING }, crypto)
);
const otherId = expectOk(ProposalIdGenerator.fromHash('b'.repeat(64)));

function createRepositories(storage: ObjectStorage) {
  return {
    proposals: new FileDecisionRecordRepository(
      storage,
      crypto,
      proposalRecordCodec
    ),
    evaluations: new FileDecisionRecordRepository(
      storage,
      crypto,
      evaluationRecordCodec
    ),
    objections: new FileDecisionRecordRepository(
      storage,
      crypto,
      objectionRecordCodec
    ),
  };
}

describe('FileDecisionRecordRepository', () => {
  let basePath: string;
  let storage: ObjectStorage;
  let repos: ReturnType<typeof createRepositories>;

  beforeEach(async () => {
    basePath = await mkdtemp(join(tmpdir(), 'townhall-decision-record-'));
    storage = new ObjectStorage(basePath);
    repos = createRepositories(storage);
  });

  afterEach(async () => {
    await rm(basePath, { recursive: true, force: true });
  });

  it('keeps the first record when a second write uses the same ID', async () => {
    const repo = repos.proposals;
    expect(await repo.save(proposal)).toMatchObject({ value: proposal.id });

    const duplicate = await repo.save(proposal);

    expect(expectErr(duplicate)).toBeInstanceOf(ConflictError);
    expect(expectOk(await repo.findById(proposal.id))).toStrictEqual(proposal);
  });

  it.each([
    { title: 'Replacement', cause: 'a mismatched ID' },
    { title: 'x'.repeat(201), cause: 'an invalid title' },
  ])('leaves the ID free when a save has $cause', async ({ title }) => {
    const repo = repos.proposals;

    const refused = await repo.save({ ...proposal, title });

    expect(refused).toMatchObject({ error: { operation: 'parse' } });
    expectOk(await repo.save(proposal));
    expect(expectOk(await repo.findById(proposal.id))).toStrictEqual(proposal);
  });

  it('stores and loads records in only the three decision object folders', async () => {
    const {
      proposals: proposalRepo,
      evaluations: evaluationRepo,
      objections: objectionRepo,
    } = repos;

    await proposalRepo.save(proposal);
    await evaluationRepo.save(evaluation);
    await objectionRepo.save(objection);

    const objects = join(basePath, 'objects');
    expect(await readdir(basePath)).toEqual(['objects']);
    expect((await readdir(objects)).sort()).toEqual([
      'evaluations',
      'objections',
      'proposals',
    ]);
    expect(await readdir(join(objects, 'proposals'))).toEqual([
      `${proposal.id}.json`,
    ]);
    expect(await readdir(join(objects, 'evaluations'))).toEqual([
      `${evaluation.id}.json`,
    ]);
    expect(await readdir(join(objects, 'objections'))).toEqual([
      `${objection.id}.json`,
    ]);
    expect(expectOk(await proposalRepo.findById(proposal.id))).toStrictEqual(
      proposal
    );
    expect(
      expectOk(await evaluationRepo.findById(evaluation.id))
    ).toStrictEqual(evaluation);
    expect(expectOk(await objectionRepo.findById(objection.id))).toStrictEqual(
      objection
    );
  });

  it('rejects a record whose computed ID differs from the file ID', async () => {
    expectOk(await storage.store('proposals', { ...proposal, id: otherId }));

    expect(expectErr(await repos.proposals.findById(otherId))).toMatchObject({
      operation: 'parse',
      message: 'Decision record ID does not match the file ID',
    });
  });

  it('rejects a payload ID that differs from the file ID', async () => {
    expectOk(await repos.proposals.save(proposal));
    const stored = expectOk(await storage.retrieve('proposals', proposal.id));
    await writeFile(
      join(basePath, 'objects', 'proposals', `${proposal.id}.json`),
      JSON.stringify({ ...stored, data: { ...stored.data, id: otherId } })
    );

    expect(
      expectErr(await repos.proposals.findById(proposal.id))
    ).toMatchObject({ operation: 'parse' });
  });

  it.each([
    {
      label: 'a control character in the title',
      change: { title: `Pilot${String.fromCharCode(7)}` },
    },
    {
      label: 'a control character in the text',
      change: { textContent: `Plan${String.fromCharCode(127)}` },
    },
    {
      label: 'a title whose padding exceeds the length limit',
      change: { title: proposal.title.padEnd(201) },
    },
    {
      label: 'an over-length text field',
      change: { textContent: 'x'.repeat(10_001) },
    },
    { label: 'an invalid agent ID', change: { agentId: 'invalid' } },
  ])('rejects $label on load', async ({ change }) => {
    expectOk(await storage.store('proposals', { ...proposal, ...change }));

    const error = expectErr(await repos.proposals.findById(proposal.id));
    expect(error.operation).toBe('parse');
    expect(error.message.split(': ', 2)).toEqual([
      'Invalid proposals data',
      ...Object.keys(change),
    ]);
  });

  it('rejects a stored evaluation with an invalid sentiment', async () => {
    const repo = repos.evaluations;
    expectOk(
      await storage.store('evaluations', {
        ...evaluation,
        sentiment: 'unknown',
      })
    );

    expect(expectErr(await repo.findById(evaluation.id))).toMatchObject({
      operation: 'parse',
      message: expect.stringMatching(/^Invalid evaluations data: sentiment: /),
    });
  });

  it('rejects a stored objection with an invalid severity', async () => {
    const repo = repos.objections;
    expectOk(
      await storage.store('objections', { ...objection, severity: 'unknown' })
    );

    expect(expectErr(await repo.findById(objection.id))).toMatchObject({
      operation: 'parse',
      message: expect.stringMatching(/^Invalid objections data: severity: /),
    });
  });

  it('returns not found for a missing record and fails a batch with that ID', async () => {
    const repo = repos.proposals;
    expectOk(await storage.store('proposals', { ...proposal }));

    expect(expectErr(await repo.findById(otherId))).toBeInstanceOf(
      NotFoundError
    );
    expect(
      expectErr(await repo.findByIds([proposal.id, otherId]))
    ).toMatchObject({
      operation: 'not_found',
    });
  });

  it('loads every listed ID in parallel batches of at most 32', async () => {
    const repo = repos.proposals;
    const records = Array.from({ length: 65 }, (_, index) =>
      expectOk(
        Proposal.create({ ...fields, title: `Proposal ${index}` }, crypto)
      )
    );
    for (const record of records) {
      expectOk(await storage.store('proposals', { ...record }));
    }
    const batches: string[][] = [];
    let batch: string[] = [];
    let active = 0;
    const retrieve = storage.retrieve.bind(storage);
    vi.spyOn(storage, 'retrieve').mockImplementation(async (type, id) => {
      if (active === 0) {
        batch = [];
        batches.push(batch);
      }
      batch.push(id);
      active++;
      try {
        return await retrieve(type, id);
      } finally {
        active--;
      }
    });
    const ids = records.map(({ id }) => id);

    const result = await repo.findByIds(ids);

    expect(result).toMatchObject({
      value: new Map(records.map((record) => [record.id, record])),
    });
    expect(batches).toEqual([
      ids.slice(0, 32),
      ids.slice(32, 64),
      ids.slice(64),
    ]);
  });
});

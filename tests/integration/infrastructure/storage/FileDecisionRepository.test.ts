import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { FileDecisionRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRepository';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import {
  ConflictError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { DebateSimulation } from '../../../../src/simulations/debate';
import {
  DECISION_STATUSES,
  DecisionSimulation,
  DecisionStatus,
  Objection,
  ObjectionIdGenerator,
  ObjectionSeverity,
} from '../../../../src/simulations/decision';
import { createDecisionWriteHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

// Frozen copy of SimulationDataSchema and its field schemas from commit 6504df9.
const legacyId = z.string().min(1).max(256);
const legacyTimestamp = z.string().min(1);
const legacySimulationSchema = z.object({
  id: legacyId,
  topic: z.string().min(1).max(500),
  createdAt: legacyTimestamp,
  status: z.enum(['active', 'voting', 'closed']),
  participantIds: z.array(legacyId).readonly(),
  argumentIds: z.array(legacyId).readonly(),
  votesToClose: z
    .array(
      z.object({
        agentId: legacyId,
        vote: z.boolean(),
        reason: z.string().optional(),
        timestamp: legacyTimestamp,
      })
    )
    .readonly(),
});

const cryptoService = new MockCryptoService();
const timestamp = expectOk(
  TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
);
const reviewer = AgentIdGenerator.generate(cryptoService);

function states() {
  const {
    decision: gathering,
    agent,
    proposal: makeProposal,
  } = createDecisionWriteHandlerFakes(1);
  const agentId = agent.id;
  const proposal = makeProposal('Start a pilot');
  const fields = { simulationId: gathering.id, agentId, timestamp };
  const objection = expectOk(
    Objection.create(
      {
        ...fields,
        agentId: reviewer,
        targetProposalId: proposal.id,
        severity: ObjectionSeverity.BLOCKING,
        textContent: 'Check costs first.',
      },
      cryptoService
    )
  );
  const proposed = expectOk(gathering.recordProposal(proposal));
  const objected = expectOk(proposed.recordObjection(objection));
  const evaluating = expectOk(
    objected.resolveObjection(
      objection.id,
      reviewer,
      'Costs confirmed.',
      timestamp
    )
  );
  const vote = { proposalIds: [proposal.id], timestamp };
  const voting = expectOk(
    expectOk(evaluating.transitionToVoting()).recordBallot({ ...vote, agentId })
  );
  const decided = expectOk(
    voting.decide({ winningProposalId: proposal.id, decidedBy: agentId })
  );
  return { gathering, evaluating, voting, decided, vote };
}

describe('FileDecisionRepository', () => {
  let basePath: string;
  let storage: ObjectStorage;
  let decisions: FileDecisionRepository;
  let debates: FileSimulationRepository;
  beforeEach(async () => {
    basePath = await mkdtemp(join(tmpdir(), 'townhall-decision-'));
    storage = new ObjectStorage(basePath);
    decisions = new FileDecisionRepository(storage, basePath);
    debates = new FileSimulationRepository(storage, basePath);
  });
  afterEach(async () => rm(basePath, { recursive: true, force: true }));

  it('saves and reloads config, objections, resolutions, ballots, winner and decider', async () => {
    const { voting, decided } = states();
    expectOk(await decisions.create(voting));
    expectOk(await decisions.save(decided));
    expect(
      expectOk(
        await new FileDecisionRepository(storage, basePath).findById(decided.id)
      )
    ).toStrictEqual(decided);
  });

  it('preserves the readable decision if the next save exceeds the file byte limit', async () => {
    const { evaluating } = states();
    expectOk(await decisions.create(evaluating));
    const [record] = evaluating.objections;
    const [resolution] = evaluating.resolutions;
    assert(record && resolution);
    const ids = Array.from({ length: 3500 }, (_, i) =>
      expectOk(ObjectionIdGenerator.fromHash(i.toString(16).padStart(64, '0')))
    );
    const note = '界'.repeat(1000);
    const large = expectOk(
      DecisionSimulation.reconstitute({
        ...evaluating,
        objections: ids.map((objectionId) => ({ ...record, objectionId })),
        resolutions: ids.map((objectionId) => ({
          ...resolution,
          objectionId,
          note,
        })),
      })
    );
    expect(expectErr(await decisions.save(large))).toMatchObject({
      operation: 'validation',
    });
    expect(expectOk(await decisions.findById(evaluating.id))).toStrictEqual(
      evaluating
    );
  });

  it('creates exclusively and preserves the first decision with the same ID', async () => {
    const { gathering, voting } = states();
    expectOk(await decisions.create(gathering));
    expect(expectErr(await decisions.create(voting))).toBeInstanceOf(
      ConflictError
    );
    expect(expectOk(await decisions.findById(gathering.id))).toStrictEqual(
      gathering
    );
  });

  it('uses the shared HEAD and reports a type mismatch when it names a debate', async () => {
    const debate = expectOk(
      DebateSimulation.create({
        topic: 'Debate topic',
        createdAt: new Date(timestamp),
        cryptoService,
      })
    );
    const { gathering } = states();
    expectOk(await decisions.create(gathering));
    expectOk(await debates.save(debate));
    expectOk(await debates.setActive(debate.id));
    expect(expectErr(await decisions.findById(debate.id))).toBeInstanceOf(
      SimulationTypeMismatchError
    );
    expect(expectErr(await decisions.getActive())).toBeInstanceOf(
      SimulationTypeMismatchError
    );
    const decision = expectOk(
      DecisionSimulation.reconstitute({ ...gathering, id: debate.id })
    );
    expect(expectErr(await decisions.save(decision))).toBeInstanceOf(
      SimulationTypeMismatchError
    );
    expect(expectErr(await decisions.delete(debate.id))).toBeInstanceOf(
      SimulationTypeMismatchError
    );
    expect(expectOk(await debates.getActive()).id).toBe(debate.id);
    expect(expectOk(await decisions.listAll())).toStrictEqual([gathering]);
    expectOk(await decisions.switchActive(gathering.id));
    expect(expectOk(await decisions.getActive()).id).toBe(gathering.id);
    expectOk(await decisions.delete(gathering.id));
    expect(expectOk(await decisions.hasActive())).toBe(false);
    expect(expectOk(await decisions.listAll())).toEqual([]);
  });

  it('M1: rejects an approval loaded before finalize and keeps the stored decision decided', async () => {
    const { voting, decided, vote } = states();
    expectOk(await decisions.create(voting));
    const approval = expectOk(await decisions.findById(voting.id));
    expectOk(await decisions.save(decided));

    const stale = expectOk(
      approval.recordBallot({ ...vote, agentId: reviewer })
    );
    expect(expectErr(await decisions.save(stale))).toBeInstanceOf(
      ConflictError
    );
    expect(expectOk(await decisions.findById(voting.id))).toStrictEqual(
      decided
    );
  });

  it('M1: refuses to overwrite an abandoned decision', async () => {
    const { gathering } = states();
    const abandoned = expectOk(gathering.abandon());
    expectOk(await decisions.create(abandoned));
    expect(expectErr(await decisions.save(gathering))).toBeInstanceOf(
      ConflictError
    );
    expect(expectOk(await decisions.findById(gathering.id))).toStrictEqual(
      abandoned
    );
  });

  it('rejects a stored voting record with no proposals after schema parsing', async () => {
    const { gathering } = states();
    const record = { ...gathering, status: DecisionStatus.VOTING };
    expectOk(await storage.store('simulations', record));
    const loaded = await decisions.findById(gathering.id);
    expect(expectErr(loaded)).toBeInstanceOf(StorageError);
    expect(expectErr(await decisions.save(gathering))).toMatchObject({
      operation: 'deserialize',
    });
    expect(
      expectOk(await storage.retrieve('simulations', gathering.id)).data
    ).toEqual(record);
  });

  it.each(DECISION_STATUSES)(
    'REG-S1: the legacy schema rejects the stored %s decision',
    async (status) => {
      const { gathering, evaluating, voting, decided } = states();
      const abandoned = expectOk(voting.abandon());
      const decision = [gathering, evaluating, voting, decided, abandoned].find(
        (sim) => sim.status === status
      );
      assert(decision);
      expectOk(await decisions.create(decision));
      const path = join(
        basePath,
        'objects',
        'simulations',
        `${decision.id}.json`
      );
      const envelope = z.object({ data: z.unknown() });
      const { data: stored } = envelope.parse(
        JSON.parse(await readFile(path, 'utf8'))
      );
      expect(stored).toMatchObject({ status });
      expect(stored).not.toHaveProperty('argumentIds');
      expect(stored).not.toHaveProperty('votesToClose');
      expect(legacySimulationSchema.safeParse(stored).success).toBe(false);
    }
  );
});

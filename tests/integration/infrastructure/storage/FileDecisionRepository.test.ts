import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, assert, beforeEach, describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { FileDecisionRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRepository';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import {
  MAX_OBJECT_FILE_BYTES,
  ObjectStorage,
} from '../../../../src/infrastructure/storage/ObjectStorage';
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
  Proposal,
  ProposalIdGenerator,
} from '../../../../src/simulations/decision';
import {
  DECISION_RECORD_BYTE_BUDGET,
  decisionCompletionReserve,
} from '../../../../src/simulations/decision/decisionByteBudget';
import {
  Evaluation,
  EvaluationSentiment,
} from '../../../../src/simulations/decision/entities/Evaluation';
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

const maxTimestamp = expectOk(
  TimestampGenerator.fromString('+010000-01-01T00:00:00.000Z')
);
const bytes = (data: object) =>
  Buffer.byteLength(JSON.stringify({ data }, null, 2));

function atContentBudget(
  budget: number,
  {
    minProposals = 1,
    blocking = false,
    requireNoBlocking = true,
    participants = 500,
  } = {}
) {
  const { evaluating } = states();
  const [objection] = evaluating.objections;
  assert(objection);
  const unresolved = {
    ...objection,
    severity: blocking ? ObjectionSeverity.BLOCKING : ObjectionSeverity.CONCERN,
  };
  const base = {
    ...evaluating,
    config: {
      ...evaluating.config,
      minProposalsBeforeVoting: minProposals,
      requireNoBlockingObjections: requireNoBlocking,
    },
    status:
      minProposals > 200
        ? DecisionStatus.GATHERING_PROPOSALS
        : DecisionStatus.EVALUATING,
    topic: '🌐'.repeat(500),
    createdAt: maxTimestamp,
    participantIds: Array.from({ length: participants }, (_, i) =>
      expectOk(
        AgentIdGenerator.fromString(
          `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`
        )
      )
    ),
    proposalIds: [
      objection.proposalId,
      ...Array.from({ length: 199 }, (_, i) =>
        expectOk(ProposalIdGenerator.fromHash(i.toString(16).padStart(64, '0')))
      ),
    ],
    objections: [unresolved],
    resolutions: [],
  };
  const record = (i: number) => ({
    ...unresolved,
    objectionId: expectOk(
      ObjectionIdGenerator.fromHash(i.toString(16).padStart(64, '0'))
    ),
  });
  const fullNote = '🌐'.repeat(1000);
  const resolution = (
    { objectionId, agentId }: typeof unresolved,
    note: string
  ) => ({
    objectionId,
    agentId,
    note,
    timestamp: maxTimestamp,
  });
  const withNotes = (count: number) => {
    const entries = Array.from({ length: count }, (_, i) => record(i));
    return {
      ...base,
      objections: [unresolved, ...entries],
      resolutions: entries.map((entry) => resolution(entry, fullNote)),
    };
  };
  const first = bytes(withNotes(1));
  const entryBytes = bytes(withNotes(2)) - first;
  const data = withNotes(1 + Math.ceil((budget - first) / entryBytes));
  const excess = bytes(data) - budget;
  const resolutions = data.resolutions.map((entry, index) => {
    const size = 4000 - Math.min(3999, Math.max(0, excess - index * 3999));
    const suffix = ['', 'x', '"', '界'][size % 4] ?? '';
    return { ...entry, note: '🌐'.repeat(Math.floor(size / 4)) + suffix };
  });
  const [last, ...previous] = resolutions;
  assert(last);
  const pending = expectOk(
    DecisionSimulation.reconstitute({ ...data, resolutions: previous })
  );
  return expectOk(
    pending.resolveObjection(
      last.objectionId,
      last.agentId,
      last.note,
      last.timestamp
    )
  );
}

const reserve = decisionCompletionReserve(500, 200, 1, 0);
const contentBudget = DECISION_RECORD_BYTE_BUDGET - reserve;
const maxResolutionNote = '\ud800'.repeat(1000);

function expectContentBudgetError(
  result: ReturnType<DecisionSimulation['recordProposal']>
) {
  expect(result.isErr() ? result.error.message : null).toBe(
    'The decision is too large for more content. If ready, cast ballots and decide.'
  );
}

function resolveBlocker(
  decision: DecisionSimulation,
  record: DecisionSimulation['objections'][number]
) {
  return expectOk(
    decision.resolveObjection(
      record.objectionId,
      record.agentId,
      maxResolutionNote,
      maxTimestamp
    )
  );
}

function castFullBallots(decision: DecisionSimulation) {
  let voting = expectOk(decision.transitionToVoting());
  for (const agentId of voting.participantIds) {
    voting = expectOk(
      voting.recordBallot({
        agentId,
        proposalIds: voting.proposalIds,
        timestamp: maxTimestamp,
      })
    );
  }
  return voting;
}

function contentUpdates(decision: DecisionSimulation) {
  const [agentId] = decision.participantIds;
  const [record] = decision.objections;
  assert(agentId && record);
  const fields = { simulationId: decision.id, agentId, timestamp };
  const subject = {
    ...fields,
    targetProposalId: record.proposalId,
    textContent: 'New review',
  };
  return {
    propose: () =>
      decision.recordProposal(
        expectOk(
          Proposal.create(
            { ...fields, title: 'New proposal', textContent: 'Start small' },
            cryptoService
          )
        )
      ),
    evaluate: (evaluatorId = agentId) =>
      decision.recordEvaluation(
        expectOk(
          Evaluation.create(
            {
              ...subject,
              agentId: evaluatorId,
              sentiment: EvaluationSentiment.CRITICAL,
            },
            cryptoService
          )
        )
      ),
    object: () =>
      decision.recordObjection(
        expectOk(
          Objection.create(
            { ...subject, severity: ObjectionSeverity.CONCERN },
            cryptoService
          )
        )
      ),
    resolve: () =>
      decision.resolveObjection(
        record.objectionId,
        record.agentId,
        'Reviewed',
        timestamp
      ),
  };
}

const contentActions: (keyof ReturnType<typeof contentUpdates>)[] = [
  'propose',
  'evaluate',
  'object',
  'resolve',
];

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

  it.each(contentActions)(
    'refuses to %s at the content budget and keeps the stored decision',
    async (action) => {
      const decision = atContentBudget(contentBudget);
      expectOk(await decisions.create(decision));
      expectContentBudgetError(contentUpdates(decision)[action]());
      expect(expectOk(await decisions.findById(decision.id))).toStrictEqual(
        decision
      );
    }
  );

  it('refuses an evaluation that leaves no room for a new participant ballot', () => {
    const participants = 499;
    const reserve = decisionCompletionReserve(participants, 200, 1, 0);
    const decision = atContentBudget(
      DECISION_RECORD_BYTE_BUDGET - reserve - 256,
      {
        participants,
      }
    );
    const newAgent = expectOk(
      AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000499')
    );
    const { evaluate } = contentUpdates(decision);

    expectOk(evaluate());
    expectContentBudgetError(evaluate(newAgent));
  });

  it('refuses an optional proposal that leaves no room for longer ballots', () => {
    const decision = atContentBudget(contentBudget - 256);
    const { evaluate, propose } = contentUpdates(decision);

    expectOk(evaluate());
    expectContentBudgetError(propose());
  });

  it('reserves a maximum-size resolution for an open blocker at the budget', () => {
    const decision = atContentBudget(contentBudget - 6256, { blocking: true });
    const [blocker] = decision.objections;
    assert(blocker);
    expectContentBudgetError(contentUpdates(decision).evaluate());
    const ready = resolveBlocker(decision, blocker);
    expect(ready.transitionToVoting().isOk()).toBe(true);
  });

  it('reserves the last required proposal and the longer ballots at the budget', () => {
    const decision = atContentBudget(contentBudget - 39_080, {
      minProposals: 201,
    });
    expectContentBudgetError(contentUpdates(decision).evaluate());
    const ready = expectOk(contentUpdates(decision).propose());
    expect(ready.transitionToVoting().isOk()).toBe(true);
  });

  it('does not reserve a resolution when the vote allows an open blocker', () => {
    const decision = atContentBudget(contentBudget - 80, {
      blocking: true,
      requireNoBlocking: false,
    });
    const updated = expectOk(contentUpdates(decision).evaluate());
    expect(updated.transitionToVoting().isOk()).toBe(true);
  });

  it('saves the result after the content budget refuses a third blocker', async () => {
    let decision = atContentBudget(contentBudget - 14_000);
    const [agentId] = decision.participantIds;
    const [targetProposalId] = decision.proposalIds;
    assert(agentId && targetProposalId);
    const objections = Array.from({ length: 3 }, (_, i) =>
      expectOk(
        Objection.create(
          {
            simulationId: decision.id,
            agentId,
            targetProposalId,
            timestamp: maxTimestamp,
            severity: ObjectionSeverity.BLOCKING,
            textContent: `Blocker ${i}`,
          },
          cryptoService
        )
      )
    );
    const [first, second, third] = objections;
    assert(first && second && third);
    decision = expectOk(decision.recordObjection(first));
    decision = expectOk(decision.recordObjection(second));
    expectContentBudgetError(decision.recordObjection(third));
    expect(decision.countOpenBlockingObjections()).toBe(2);
    expectOk(await decisions.create(decision));

    for (const record of decision.objections) {
      if (objections.some(({ id }) => id === record.objectionId)) {
        decision = resolveBlocker(decision, record);
      }
    }
    expectOk(await decisions.save(decision));
    const voting = castFullBallots(decision);
    expectOk(await decisions.save(voting));
    const decided = expectOk(
      voting.decide({ decidedBy: agentId, winningProposalId: targetProposalId })
    );
    expectOk(await decisions.save(decided));
    const file = await readFile(
      join(basePath, 'objects', 'simulations', `${decided.id}.json`)
    );
    expect(file.byteLength).toBeLessThan(MAX_OBJECT_FILE_BYTES);
  });

  it('saves all full ballots and the final decision at the content budget', async () => {
    const decision = atContentBudget(contentBudget);
    expect(bytes(decision)).toBe(contentBudget);
    expect(contentBudget + reserve).toBeLessThan(MAX_OBJECT_FILE_BYTES);
    expectOk(await decisions.create(decision));

    const voting = castFullBallots(decision);
    expectOk(await decisions.save(voting));
    const [decidedBy] = voting.participantIds;
    const [winningProposalId] = voting.proposalIds;
    assert(decidedBy && winningProposalId);
    const decided = expectOk(voting.decide({ decidedBy, winningProposalId }));
    expectOk(await decisions.save(decided));

    const file = await readFile(
      join(basePath, 'objects', 'simulations', `${decided.id}.json`)
    );
    expect(file.byteLength).toBeLessThan(MAX_OBJECT_FILE_BYTES);
    expect(expectOk(await decisions.findById(decided.id))).toStrictEqual(
      decided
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
      const envelope = z.object({ data: z.looseObject({}) });
      const { data: stored } = envelope.parse(
        JSON.parse(await readFile(path, 'utf8'))
      );
      expect(stored).toMatchObject({ status });
      expect(stored).not.toHaveProperty('argumentIds');
      expect(stored).not.toHaveProperty('votesToClose');
      expect(legacySimulationSchema.safeParse(stored).success).toBe(false);
      if (status === DecisionStatus.VOTING) {
        expect(
          legacySimulationSchema.safeParse({
            ...stored,
            argumentIds: [],
            votesToClose: [],
          }).success
        ).toBe(true);
      }
    }
  );
});

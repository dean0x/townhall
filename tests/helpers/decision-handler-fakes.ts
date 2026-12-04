import { vi } from 'vitest';
import type { IEventBus } from '../../src/application/ports/IEventBus';
import type { ILogger } from '../../src/application/ports/ILogger';
import { Agent } from '../../src/core/entities/Agent';
import type { IAgentRepository } from '../../src/core/repositories/IAgentRepository';
import type { ITimestampService } from '../../src/core/services/ITimestampService';
import type { IAction } from '../../src/core/simulation/IAction';
import { AgentIdGenerator } from '../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../src/core/value-objects/Timestamp';
import { ok } from '../../src/shared/result';
import {
  DEFAULT_DECISION_CONFIG,
  DecisionSimulation,
  type DecisionVotingRules,
  Proposal,
} from '../../src/simulations/decision';
import type {
  IDecisionRecordRepository,
  IDecisionRepository,
} from '../../src/simulations/decision/repositories';
import { DeterministicCryptoService } from './MockCryptoService';
import { expectOk } from './result-assertions';

export const DECISION_TEST_TIME = '2026-12-04T12:00:00.000Z';

export function createDecisionHandlerFakes() {
  const decisionRepo = {
    create: vi.fn<IDecisionRepository['create']>(async (decision) =>
      ok(decision.id)
    ),
    save: vi.fn<IDecisionRepository['save']>(),
    findById: vi.fn<IDecisionRepository['findById']>(),
    getActive: vi.fn<IDecisionRepository['getActive']>(),
    setActive: vi.fn<IDecisionRepository['setActive']>(),
    switchActive: vi.fn<IDecisionRepository['switchActive']>(async () =>
      ok(undefined)
    ),
    hasActive: vi.fn<IDecisionRepository['hasActive']>(),
    clearActive: vi
      .fn<IDecisionRepository['clearActive']>()
      .mockResolvedValue(ok(undefined)),
    listAll: vi.fn<IDecisionRepository['listAll']>(),
    exists: vi.fn<IDecisionRepository['exists']>(),
    delete: vi.fn<IDecisionRepository['delete']>(),
  } satisfies IDecisionRepository;

  const eventBus = {
    publish: vi.fn<IEventBus['publish']>().mockResolvedValue(undefined),
    subscribe: vi.fn<IEventBus['subscribe']>(),
    unsubscribe: vi.fn<IEventBus['unsubscribe']>(),
  } satisfies IEventBus;

  const logger = {
    debug: vi.fn<ILogger['debug']>(),
    info: vi.fn<ILogger['info']>(),
    warn: vi.fn<ILogger['warn']>(),
    error: vi.fn<ILogger['error']>(),
    child: vi.fn<ILogger['child']>(),
  } satisfies ILogger;

  const timestampService = {
    now: () => DECISION_TEST_TIME,
    parse: vi.fn<ITimestampService['parse']>(),
    format: vi.fn<ITimestampService['format']>(),
  } satisfies ITimestampService;

  return {
    decisionRepo,
    eventBus,
    logger,
    timestampService,
    cryptoService: new DeterministicCryptoService(),
  };
}

export function createDecisionWriteHandlerFakes(
  minProposalsBeforeVoting = 2,
  votingRules: Partial<DecisionVotingRules> = {}
) {
  const fakes = createDecisionHandlerFakes();
  const agent = expectOk(
    Agent.create({
      id: AgentIdGenerator.generate(fakes.cryptoService),
      name: 'Test agent',
      type: 'human',
      capabilities: ['analysis'],
      description: 'Test agent',
      filePath: 'agents/test.md',
    })
  );
  const agentRepo = {
    findById: vi
      .fn<IAgentRepository['findById']>()
      .mockResolvedValue(ok(agent)),
  } satisfies Pick<IAgentRepository, 'findById'>;
  const timestamp = expectOk(TimestampGenerator.fromString(DECISION_TEST_TIME));
  const decision = expectOk(
    DecisionSimulation.create({
      topic: 'Park design',
      createdAt: timestamp,
      cryptoService: fakes.cryptoService,
      config: {
        ...DEFAULT_DECISION_CONFIG,
        minProposalsBeforeVoting,
        votingRules: { ...DEFAULT_DECISION_CONFIG.votingRules, ...votingRules },
      },
    })
  );
  fakes.decisionRepo.getActive.mockResolvedValue(ok(decision));
  fakes.decisionRepo.save.mockImplementation(async ({ id }) => ok(id));

  function proposal(title: string, agentId = agent.id) {
    return expectOk(
      Proposal.create(
        {
          title,
          textContent: 'Use the space near the entrance.',
          simulationId: decision.id,
          agentId,
          timestamp,
        },
        fakes.cryptoService
      )
    );
  }

  return { ...fakes, agent, agentRepo, decision, proposal };
}

export function createDecisionQueryFakes() {
  const fakes = createDecisionWriteHandlerFakes();
  const first = fakes.proposal('Plant trees');
  const second = fakes.proposal(
    'Build a path',
    AgentIdGenerator.generate(fakes.cryptoService)
  );
  const unlisted = fakes.proposal('Add a pond');
  const evaluating = expectOk(
    expectOk(fakes.decision.recordProposal(first)).recordProposal(second)
  );
  fakes.decisionRepo.getActive.mockResolvedValue(ok(evaluating));
  return { ...fakes, first, second, unlisted, evaluating };
}

export function createDecisionRecordRepositoryFake<
  TId extends string,
  TRecord extends IAction<TId>,
>() {
  type Port = IDecisionRecordRepository<TRecord, TId>;
  return {
    save: vi.fn<Port['save']>(async (record) => ok(record.id)),
    findById: vi.fn<Port['findById']>(),
    findByIds: vi.fn<Port['findByIds']>().mockResolvedValue(ok(new Map())),
  } satisfies Port;
}

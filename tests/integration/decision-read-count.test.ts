import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { CommandBus } from '../../src/application/handlers/CommandBus';
import { FinalizeDecisionHandler } from '../../src/application/handlers/decision/FinalizeDecisionHandler';
import { GetDecisionHandler } from '../../src/application/handlers/decision/GetDecisionHandler';
import { SubmitProposalHandler } from '../../src/application/handlers/decision/SubmitProposalHandler';
import { QueryBus } from '../../src/application/handlers/QueryBus';
import { AgentIdGenerator } from '../../src/core/value-objects/AgentId';
import { GenericVoteCalculator } from '../../src/core/voting';
import { FileDecisionRecordRepository } from '../../src/infrastructure/storage/decision/FileDecisionRecordRepository';
import { FileDecisionRepository } from '../../src/infrastructure/storage/decision/FileDecisionRepository';
import {
  evaluationRecordCodec,
  proposalRecordCodec,
} from '../../src/infrastructure/storage/decision/schemas';
import { FileSimulationCatalog } from '../../src/infrastructure/storage/FileSimulationCatalog';
import { FileSimulationRepository } from '../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../src/infrastructure/storage/ObjectStorage';
import { DecideCommand } from '../../src/interfaces/cli/commands/DecideCommand';
import { ProposeCommand } from '../../src/interfaces/cli/commands/ProposeCommand';
import { StatusCommand } from '../../src/interfaces/cli/commands/StatusCommand';
import {
  DecisionRelationshipBuilder,
  DecisionVoteCalculator,
  ProposalValidator,
} from '../../src/simulations/decision';
import { createDecisionWriteHandlerFakes } from '../helpers/decision-handler-fakes';
import { expectOk } from '../helpers/result-assertions';

let basePath: string;
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(basePath, { force: true, recursive: true });
});

async function setup(phase: 'evaluating' | 'voting') {
  basePath = await mkdtemp(join(tmpdir(), 'townhall-decision-read-'));
  const storage = new ObjectStorage(basePath);
  const decisions = new FileDecisionRepository(storage, basePath);
  const fakes = createDecisionWriteHandlerFakes(1);
  const { agent, cryptoService, decision: initial, proposal } = fakes;
  const proposals = new FileDecisionRecordRepository(
    storage,
    cryptoService,
    proposalRecordCodec
  );
  const timestamp = initial.createdAt;
  function voter(index: number) {
    if (index === 0) return agent.id;
    return expectOk(
      AgentIdGenerator.fromString(
        `d9428888-122b-4d77-8d4d-${String(index).padStart(12, '0')}`
      )
    );
  }
  let decision = initial;
  for (let index = 0; index < 150; index++) {
    const record = proposal(`Site ${index + 1}`, voter(index % 50));
    expectOk(await proposals.save(record));
    decision = expectOk(decision.recordProposal(record));
  }
  expectOk(await proposals.save(proposal('Unlisted site')));
  if (phase === 'voting') {
    decision = expectOk(decision.transitionToVoting());
    const proposalIds = decision.proposalIds.slice(0, 1);
    for (let index = 0; index < 50; index++) {
      decision = expectOk(
        decision.recordBallot({ agentId: voter(index), timestamp, proposalIds })
      );
    }
  }
  expectOk(await decisions.create(decision));
  expectOk(await decisions.setActive(decision.id));
  const retrieve = vi.spyOn(storage, 'retrieve');
  const { agentRepo, eventBus, logger, timestampService } = fakes;
  const bus = new CommandBus();
  bus.register(
    'SubmitProposalCommand',
    new SubmitProposalHandler(
      agentRepo,
      decisions,
      proposals,
      new ProposalValidator(new DecisionRelationshipBuilder()),
      cryptoService,
      timestampService,
      eventBus,
      logger
    )
  );
  bus.register(
    'FinalizeDecisionCommand',
    new FinalizeDecisionHandler(
      agentRepo,
      decisions,
      proposals,
      new FileDecisionRecordRepository(
        storage,
        cryptoService,
        evaluationRecordCodec
      ),
      new DecisionVoteCalculator(new GenericVoteCalculator()),
      timestampService,
      eventBus,
      logger
    )
  );
  const context = { logger, exitOnError: false };
  const propose = () =>
    new ProposeCommand(bus, context)
      .build()
      .parseAsync(
        [
          '--agent',
          agent.id,
          '--title',
          'New site',
          '--content',
          'Use the north lot.',
        ],
        { from: 'user' }
      );
  const decide = () =>
    new DecideCommand(bus, context)
      .build()
      .parseAsync(['--agent', agent.id], { from: 'user' });
  const writeReads = [
    ['simulations', decision.id],
    ...decision.proposalIds.map((id) => ['proposals', id]),
    ['simulations', decision.id],
  ];
  return {
    storage,
    decisions,
    decision,
    retrieve,
    logger,
    propose,
    decide,
    writeReads,
  };
}

it('reads only the aggregate twice for status with 150 proposals and 50 ballots', async () => {
  const {
    storage,
    decisions,
    decision: { id },
    retrieve,
    logger,
  } = await setup('voting');
  const queryBus = new QueryBus();
  queryBus.register('GetDecisionQuery', new GetDecisionHandler(decisions));
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const status = new StatusCommand(
    new FileSimulationCatalog(storage, basePath),
    new FileSimulationRepository(storage, basePath),
    queryBus,
    { logger, exitOnError: false }
  ).build();

  await status.parseAsync([], { from: 'user' });

  expect(retrieve.mock.calls).toEqual([
    ['simulations', id],
    ['simulations', id],
  ]);
  expect(output).toHaveBeenCalledWith('  Proposals: 150');
  expect(output).toHaveBeenCalledWith('  Votes: 50 ballots of 50 participants');
});

it('reads each listed proposal once for decide with 150 proposals and 50 ballots', async () => {
  const { decide, retrieve, writeReads } = await setup('voting');
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});

  await decide();

  expect(output).toHaveBeenCalledWith(
    expect.stringMatching(/^Site 1 \([a-f0-9]{7}\) — 50\/50 approvals$/)
  );
  expect(retrieve.mock.calls.toSorted()).toEqual(writeReads.toSorted());
});

it('reads each of 150 listed proposals once for propose before voting', async () => {
  const { propose, retrieve, writeReads } = await setup('evaluating');
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});

  await propose();

  expect(output).toHaveBeenCalledWith('  Proposal: New site');
  expect(retrieve.mock.calls.toSorted()).toEqual(writeReads.toSorted());
});

it('reads only the aggregate when propose is refused after 50 ballots', async () => {
  const { decision, propose, retrieve } = await setup('voting');
  const output = vi.spyOn(console, 'error').mockImplementation(() => {});

  await propose();

  expect(output).toHaveBeenCalledWith(
    expect.stringContaining('This action is allowed only before voting')
  );
  expect(retrieve.mock.calls).toEqual([['simulations', decision.id]]);
});

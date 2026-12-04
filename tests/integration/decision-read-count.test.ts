import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, expect, it, vi } from 'vitest';
import { GetDecisionHandler } from '../../src/application/handlers/decision/GetDecisionHandler';
import { QueryBus } from '../../src/application/handlers/QueryBus';
import { AgentIdGenerator } from '../../src/core/value-objects/AgentId';
import { FileDecisionRecordRepository } from '../../src/infrastructure/storage/decision/FileDecisionRecordRepository';
import { FileDecisionRepository } from '../../src/infrastructure/storage/decision/FileDecisionRepository';
import { proposalRecordCodec } from '../../src/infrastructure/storage/decision/schemas';
import { FileSimulationCatalog } from '../../src/infrastructure/storage/FileSimulationCatalog';
import { FileSimulationRepository } from '../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../src/infrastructure/storage/ObjectStorage';
import { StatusCommand } from '../../src/interfaces/cli/commands/StatusCommand';
import { createDecisionWriteHandlerFakes } from '../helpers/decision-handler-fakes';
import { expectOk } from '../helpers/result-assertions';

let basePath: string;
afterEach(async () => {
  vi.restoreAllMocks();
  await rm(basePath, { force: true, recursive: true });
});

async function seed(storage: ObjectStorage, decisions: FileDecisionRepository) {
  const {
    cryptoService,
    decision: initial,
    logger,
    proposal,
  } = createDecisionWriteHandlerFakes(1);
  const proposals = new FileDecisionRecordRepository(
    storage,
    cryptoService,
    proposalRecordCodec
  );
  const timestamp = initial.createdAt;
  function voter(index: number) {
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
  decision = expectOk(decision.transitionToVoting());
  const proposalIds = decision.proposalIds.slice(0, 1);
  for (let index = 0; index < 50; index++) {
    decision = expectOk(
      decision.recordBallot({ agentId: voter(index), timestamp, proposalIds })
    );
  }
  expectOk(await decisions.create(decision));
  expectOk(await decisions.setActive(decision.id));
  return { id: decision.id, logger };
}

it('reads only the aggregate twice for status with 150 proposals and 50 ballots', async () => {
  basePath = await mkdtemp(join(tmpdir(), 'townhall-decision-read-'));
  const storage = new ObjectStorage(basePath);
  const decisions = new FileDecisionRepository(storage, basePath);
  const { id, logger } = await seed(storage, decisions);
  const queryBus = new QueryBus();
  queryBus.register('GetDecisionQuery', new GetDecisionHandler(decisions));
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const retrieve = vi.spyOn(storage, 'retrieve');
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

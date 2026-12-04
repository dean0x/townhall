import 'reflect-metadata';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { FileDecisionRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRepository';
import { FileSimulationCatalog } from '../../../../src/infrastructure/storage/FileSimulationCatalog';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { ListCommand } from '../../../../src/interfaces/cli/commands/ListCommand';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import {
  ArgumentIdGenerator,
  DebateSimulation,
} from '../../../../src/simulations/debate';
import {
  DecisionSimulation,
  DecisionStatus,
} from '../../../../src/simulations/decision';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const params = {
  topic: 'Select a pilot project',
  createdAt: expectOk(
    TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
  ),
  cryptoService: new MockCryptoService(),
};
const debate = expectOk(DebateSimulation.create(params)).addArgument(
  expectOk(ArgumentIdGenerator.fromHash('c'.repeat(64)))
);
const decision = expectOk(DecisionSimulation.create(params));
const decisionSummary = {
  id: decision.id,
  type: 'decision',
  topic: params.topic,
  status: decision.status,
  createdAt: params.createdAt,
  participantCount: 0,
};
const debateSummary = {
  ...decisionSummary,
  id: debate.id,
  type: 'debate',
  status: debate.status,
  actionCount: 1,
};
const otherId = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));

async function storeSimulations(storage: ObjectStorage, basePath: string) {
  expectOk(await new FileSimulationRepository(storage, basePath).save(debate));
  expectOk(
    await new FileDecisionRepository(storage, basePath).create(decision)
  );
}

async function runList(catalog: FileSimulationCatalog) {
  const { logger } = createDecisionHandlerFakes();
  const command = new ListCommand(catalog, {
    logger,
    exitOnError: true,
  }).build();
  const savedExitCode = process.exitCode;
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  process.exitCode = 0;
  try {
    await command.parseAsync([], { from: 'user' });
    return {
      exitCode: process.exitCode,
      output: output.mock.calls,
      errors: errors.mock.calls,
    };
  } finally {
    process.exitCode = savedExitCode;
    vi.restoreAllMocks();
  }
}

describe('FileSimulationCatalog', () => {
  let basePath: string;
  let storage: ObjectStorage;
  let catalog: FileSimulationCatalog;

  beforeEach(async () => {
    basePath = await mkdtemp(join(tmpdir(), 'townhall-catalog-'));
    storage = new ObjectStorage(basePath);
    catalog = new FileSimulationCatalog(storage, basePath);
    await storeSimulations(storage, basePath);
  });
  afterEach(async () => rm(basePath, { recursive: true, force: true }));

  it('lists summaries for both stored types', async () => {
    expect(expectOk(await catalog.listSummaries())).toEqual(
      expect.arrayContaining([debateSummary, decisionSummary])
    );
  });

  it('skips entries with invalid IDs', async () => {
    await writeFile(
      join(basePath, 'objects', 'simulations', 'not-an-id.json'),
      '{}'
    );

    const entries = expectOk(await catalog.listSummaries());

    expect(entries).toHaveLength(2);
    expect(entries).toEqual(
      expect.arrayContaining([debateSummary, decisionSummary])
    );
  });

  it('skips a record that vanishes after the folder read and exits with code 0', async () => {
    const catalog = new FileSimulationCatalog(
      {
        list: async (type) => {
          const listed = await storage.list(type);
          expectOk(await storage.delete(type, decision.id));
          return listed;
        },
        retrieve: storage.retrieve.bind(storage),
        validateId: storage.validateId.bind(storage),
      },
      basePath
    );

    const result = await runList(catalog);

    expect(result.output).toContainEqual(['   Topic: Select a pilot project']);
    expect(result.errors).toEqual([]);
    expect(result.exitCode).toBe(0);
  });

  it('lists an error for a bad record without hiding the good summaries', async () => {
    expectOk(
      await storage.store('simulations', {
        ...decision,
        id: otherId,
        status: DecisionStatus.DECIDED,
      })
    );
    const entries = expectOk(await catalog.listSummaries());
    expect(entries).toHaveLength(3);
    expect(entries).toEqual(
      expect.arrayContaining([
        debateSummary,
        decisionSummary,
        { id: otherId, error: expect.any(StorageError) },
      ])
    );

    const result = await runList(catalog);
    expect(result.errors).toContainEqual([
      expect.stringContaining(`❌ ${otherId}:`),
    ]);
    expect(result.exitCode).toBe(1);
  });

  it('reads HEAD and switches it between the two types', async () => {
    expect(expectErr(await catalog.getActiveSummary())).toBeInstanceOf(
      NotFoundError
    );
    const debates = new FileSimulationRepository(storage, basePath);
    expectOk(await debates.setActive(debate.id));
    expect(expectOk(await catalog.getActiveSummary())).toEqual(debateSummary);
    expect(expectOk(await catalog.switchActive(decision.id))).toEqual(
      decisionSummary
    );
    expect(expectOk(await catalog.getActiveSummary())).toEqual(decisionSummary);
    const decisions = new FileDecisionRepository(storage, basePath);
    expect(expectOk(await decisions.getActive()).id).toBe(decision.id);
  });

  it('preserves HEAD if the switch target is absent or invalid', async () => {
    const debates = new FileSimulationRepository(storage, basePath);
    expectOk(await debates.setActive(debate.id));
    expect(expectErr(await catalog.switchActive(otherId))).toBeInstanceOf(
      NotFoundError
    );
    expectOk(await storage.store('simulations', { id: otherId }));
    expect(expectErr(await catalog.switchActive(otherId))).toBeInstanceOf(
      StorageError
    );
    expect(expectOk(await debates.getActive()).id).toBe(debate.id);
  });
});

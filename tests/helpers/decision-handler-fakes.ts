import { vi } from 'vitest';
import type { IEventBus } from '../../src/application/ports/IEventBus';
import type { ILogger } from '../../src/application/ports/ILogger';
import type { ITimestampService } from '../../src/core/services/ITimestampService';
import { ok } from '../../src/shared/result';
import type { IDecisionRepository } from '../../src/simulations/decision/repositories';
import { DeterministicCryptoService } from './MockCryptoService';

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
    clearActive: vi.fn<IDecisionRepository['clearActive']>(),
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

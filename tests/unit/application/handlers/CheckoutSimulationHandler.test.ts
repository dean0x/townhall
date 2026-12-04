import { describe, expect, it, vi } from 'vitest';
import { CheckoutSimulationHandler } from '../../../../src/application/handlers/CheckoutSimulationHandler';
import type { ISimulationCatalog } from '../../../../src/core/repositories/ISimulationCatalog';
import type { SimulationSummary } from '../../../../src/core/simulation/ISimulation';
import { SimulationTypeFactory } from '../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));

describe('CheckoutSimulationHandler', () => {
  it('returns the selected decision summary', async () => {
    const summary: SimulationSummary = {
      id,
      type: SimulationTypeFactory.DECISION,
      topic: 'Park design',
      status: 'voting',
      createdAt: expectOk(
        TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
      ),
      participantCount: 3,
    };
    const switchActive = vi.fn<ISimulationCatalog['switchActive']>(
      async (requested) =>
        requested === id
          ? ok(summary)
          : err(new NotFoundError('Simulation', requested))
    );
    const handler = new CheckoutSimulationHandler({ switchActive });

    expect(expectOk(await handler.handle({ simulationId: id }))).toEqual(
      summary
    );
  });

  it.each([
    new NotFoundError('Simulation', id),
    new StorageError('Cannot write HEAD', 'switch'),
  ])('returns the catalog error: $message', async (error) => {
    const handler = new CheckoutSimulationHandler({
      switchActive: async () => err(error),
    });

    expect(expectErr(await handler.handle({ simulationId: id }))).toBe(error);
  });
});

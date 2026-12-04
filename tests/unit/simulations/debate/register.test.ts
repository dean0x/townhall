import { describe, expect, it, vi } from 'vitest';
import {
  createSimulationTypeRegistry,
  SimulationTypeFactory,
} from '../../../../src/core/simulation';
import { ConflictError } from '../../../../src/shared/errors';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe('debate registration', () => {
  it('does not register debate on import', async () => {
    vi.resetModules();
    const registry = createSimulationTypeRegistry();

    await import('../../../../src/simulations/debate/register');
    await import('../../../../src/simulations/debate');

    expect(registry.getAll()).toEqual([]);
  });

  it('registers debate in the supplied registry', async () => {
    const registry = createSimulationTypeRegistry();
    const { DebateTypeInfo, registerDebateSimulationType } = await import(
      '../../../../src/simulations/debate'
    );

    expectOk(registerDebateSimulationType(registry));

    expect(expectOk(registry.get(SimulationTypeFactory.DEBATE))).toEqual(
      DebateTypeInfo
    );
  });

  it('returns a conflict on a second registration in the same registry', async () => {
    const registry = createSimulationTypeRegistry();
    const { registerDebateSimulationType } = await import(
      '../../../../src/simulations/debate/register'
    );
    expectOk(registerDebateSimulationType(registry));

    expect(expectErr(registerDebateSimulationType(registry))).toBeInstanceOf(
      ConflictError
    );
  });
});

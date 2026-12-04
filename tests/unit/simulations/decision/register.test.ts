import { afterEach, describe, expect, it, vi } from 'vitest';
import * as registryModule from '../../../../src/core/simulation/SimulationTypeRegistry';
import { ConflictError } from '../../../../src/shared/errors';
import { DecisionTypeInfo } from '../../../../src/simulations/decision/DecisionConfig';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe('decision registration', () => {
  afterEach(() => vi.restoreAllMocks());

  it('registers decision only after an explicit call and only in the supplied registry', async () => {
    const registry = registryModule.createSimulationTypeRegistry();
    const other = registryModule.createSimulationTypeRegistry();
    vi.spyOn(registryModule, 'createSimulationTypeRegistry').mockReturnValue(
      registry
    );
    const { registerDecisionSimulationType } = await import(
      '../../../../src/simulations/decision/register'
    );

    expect(registry.getAll()).toEqual([]);
    expectOk(registerDecisionSimulationType(registry));

    expect(registry.getAll()).toEqual([DecisionTypeInfo]);
    expect(other.getAll()).toEqual([]);
  });

  it('returns a conflict on a second registration in the same registry', async () => {
    const registry = registryModule.createSimulationTypeRegistry();
    const { registerDecisionSimulationType } = await import(
      '../../../../src/simulations/decision/register'
    );
    expectOk(registerDecisionSimulationType(registry));

    const result = registerDecisionSimulationType(registry);

    expect(expectErr(result)).toBeInstanceOf(ConflictError);
  });
});

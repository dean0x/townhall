import { describe, expect, expectTypeOf, it } from 'vitest';
import {
  type SimulationType,
  SimulationTypeFactory,
} from '../../../src/core/simulation/SimulationType';
import { SimulationTypeMismatchError } from '../../../src/shared/errors';

describe('SimulationTypeMismatchError', () => {
  it('uses simulation types for both inputs and fields', () => {
    const expectedType = SimulationTypeFactory.create('debate');
    const actualType = SimulationTypeFactory.create('decision');
    const error = new SimulationTypeMismatchError(expectedType, actualType);

    expectTypeOf(
      SimulationTypeMismatchError
    ).constructorParameters.toEqualTypeOf<[SimulationType, SimulationType]>();
    expectTypeOf(error.expectedType).toEqualTypeOf<SimulationType>();
    expectTypeOf(error.actualType).toEqualTypeOf<SimulationType>();
    expect(error.message).toBe(
      "Expected simulation type 'debate'. Found 'decision'. Run checkout."
    );
  });
});

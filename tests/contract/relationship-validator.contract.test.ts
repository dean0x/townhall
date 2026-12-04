import { describe, expect, it } from 'vitest';
import type { IRelationshipValidator } from '../../src/core/relationships';
import { SimulationIdGenerator } from '../../src/core/value-objects/SimulationId';
import { ValidationError } from '../../src/shared/errors';
import {
  type DecisionActionRef,
  type DecisionRelationshipType,
  DecisionRelationshipValidator,
} from '../../src/simulations/decision';
import { expectErr, expectOk } from '../helpers/result-assertions';

const validator: IRelationshipValidator<
  DecisionActionRef,
  DecisionActionRef,
  DecisionRelationshipType
> = new DecisionRelationshipValidator();

const source: DecisionActionRef = Object.freeze({
  id: 'a'.repeat(64),
  simulationId: expectOk(SimulationIdGenerator.fromHash('b'.repeat(64))),
  actionType: 'proposal',
});
const target = Object.freeze({ ...source, id: 'c'.repeat(64) });

// Exercise the core contract through the decision strategy.
describe('IRelationshipValidator contract: decision', () => {
  it('returns Ok with no value for a valid readonly target list', () => {
    const targets = Object.freeze([target, { ...target, id: 'd'.repeat(64) }]);

    expect(expectOk(validator.validate(source, targets, 'depends_on'))).toBe(
      undefined
    );
  });

  it('returns a ValidationError as Err for an invalid relationship', () => {
    const result = validator.validate(
      source,
      Object.freeze([source]),
      'supersedes'
    );

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});

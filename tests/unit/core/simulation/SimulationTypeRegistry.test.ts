import 'reflect-metadata';
import { describe, expect, it } from 'vitest';
import {
  createSimulationTypeRegistry,
  SimulationTypeFactory,
  type SimulationTypeInfo,
} from '../../../../src/core/simulation';
import { isAction } from '../../../../src/core/simulation/IAction';
import { ConflictError, ValidationError } from '../../../../src/shared/errors';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const debate: SimulationTypeInfo = {
  type: SimulationTypeFactory.DEBATE,
  name: 'Debate',
  description: 'A debate simulation type',
  actionTypes: ['argument'],
};

const decision: SimulationTypeInfo = {
  type: SimulationTypeFactory.DECISION,
  name: 'Decision',
  description: 'A decision simulation type',
  actionTypes: ['proposal'],
};

describe('createSimulationTypeRegistry', () => {
  it('returns a frozen registry with no reset method', () => {
    const registry = createSimulationTypeRegistry();

    expect(Object.isFrozen(registry)).toBe(true);
    expect(registry).not.toHaveProperty('clear');
  });

  it('keeps registrations separate between instances', () => {
    const first = createSimulationTypeRegistry();
    const second = createSimulationTypeRegistry();

    expectOk(first.register(debate));
    expectOk(second.register(decision));

    expect(first.getAll()).toEqual([debate]);
    expect(second.getAll()).toEqual([decision]);
  });

  it('returns success and stores the type metadata', () => {
    const registry = createSimulationTypeRegistry();

    expectOk(registry.register(debate));

    expect(registry.has(debate.type)).toBe(true);
    expect(expectOk(registry.get(debate.type))).toEqual(debate);
  });

  it('keeps the registered metadata when the caller changes its input', () => {
    const registry = createSimulationTypeRegistry();
    const input = { ...debate, actionTypes: [...debate.actionTypes] };
    expectOk(registry.register(input));

    input.type = decision.type;
    input.actionTypes.push('proposal');

    expect(registry.getTypeNames()).toEqual(['debate']);
    expect(expectOk(registry.get(debate.type))).toEqual(debate);
  });

  it('prevents changes to metadata returned by get', () => {
    const registry = createSimulationTypeRegistry();
    expectOk(registry.register(debate));
    const stored = expectOk(registry.get(debate.type));

    expect(Reflect.set(stored, 'name', 'Changed')).toBe(false);
    expect(Object.isFrozen(stored.actionTypes)).toBe(true);
    expect(expectOk(registry.get(debate.type))).toEqual(debate);
  });

  it('returns a conflict without replacement when a type already exists', () => {
    const registry = createSimulationTypeRegistry();
    expectOk(registry.register(debate));

    const result = registry.register({ ...debate, name: 'Other debate' });

    expect(expectErr(result)).toBeInstanceOf(ConflictError);
    expect(expectOk(registry.get(debate.type))).toEqual(debate);
  });

  it('returns a validation error for an unknown type', () => {
    const registry = createSimulationTypeRegistry();

    expect(registry.has('unknown')).toBe(false);
    expect(expectErr(registry.get('unknown'))).toBeInstanceOf(ValidationError);
  });

  it('lists no registrations in a new registry', () => {
    const registry = createSimulationTypeRegistry();

    expect(registry.getAll()).toEqual([]);
    expect(registry.getTypeNames()).toEqual([]);
    expect(registry.count).toBe(0);
  });

  it('lists and counts all registrations', () => {
    const registry = createSimulationTypeRegistry();
    expectOk(registry.register(debate));
    expectOk(registry.register(decision));

    expect(registry.getAll()).toEqual([debate, decision]);
    expect(registry.getTypeNames()).toEqual(['debate', 'decision']);
    expect(registry.count).toBe(2);
  });

  it('returns a snapshot of the current registrations', () => {
    const registry = createSimulationTypeRegistry();
    expectOk(registry.register(debate));
    const snapshot = registry.getAll();

    expectOk(registry.register(decision));

    expect(snapshot).toEqual([debate]);
  });
});

describe('SimulationType', () => {
  describe('SimulationTypeFactory.create', () => {
    it('should create valid simulation types', () => {
      const debate = SimulationTypeFactory.create('debate');
      const decision = SimulationTypeFactory.create('decision');
      const brainstorm = SimulationTypeFactory.create('brainstorm');

      expect(debate).toBe('debate');
      expect(decision).toBe('decision');
      expect(brainstorm).toBe('brainstorm');
    });
  });

  describe('SimulationTypeFactory.isValid', () => {
    it('should return true for valid type names', () => {
      expect(SimulationTypeFactory.isValid('debate')).toBe(true);
      expect(SimulationTypeFactory.isValid('decision')).toBe(true);
      expect(SimulationTypeFactory.isValid('brainstorm')).toBe(true);
    });

    it('should return false for invalid type names', () => {
      expect(SimulationTypeFactory.isValid('invalid')).toBe(false);
      expect(SimulationTypeFactory.isValid('')).toBe(false);
      expect(SimulationTypeFactory.isValid('DEBATE')).toBe(false); // Case sensitive
    });
  });

  describe('SimulationTypeFactory constants', () => {
    it('should provide type-safe constants', () => {
      expect(SimulationTypeFactory.DEBATE).toBe('debate');
      expect(SimulationTypeFactory.DECISION).toBe('decision');
      expect(SimulationTypeFactory.BRAINSTORM).toBe('brainstorm');
    });
  });
});

describe('isAction', () => {
  const validAction = {
    id: 'action-123',
    simulationId: 'sim-456',
    agentId: 'agent-789',
    timestamp: '2025-01-01T10:00:00.000Z',
    actionType: 'argument',
    textContent: 'This is a test argument',
  };

  it('should return true for valid action', () => {
    expect(isAction(validAction)).toBe(true);
  });

  it('should return true for action with empty textContent', () => {
    expect(isAction({ ...validAction, textContent: '' })).toBe(true);
  });

  it('should return false for null', () => {
    expect(isAction(null)).toBe(false);
  });

  it('should return false for undefined', () => {
    expect(isAction(undefined)).toBe(false);
  });

  it('should return false for non-object', () => {
    expect(isAction('string')).toBe(false);
    expect(isAction(123)).toBe(false);
  });

  it('should return false for empty id', () => {
    expect(isAction({ ...validAction, id: '' })).toBe(false);
  });

  it('should return false for empty simulationId', () => {
    expect(isAction({ ...validAction, simulationId: '' })).toBe(false);
  });

  it('should return false for empty agentId', () => {
    expect(isAction({ ...validAction, agentId: '' })).toBe(false);
  });

  it('should return false for empty actionType', () => {
    expect(isAction({ ...validAction, actionType: '' })).toBe(false);
  });

  it('should return false for empty timestamp', () => {
    expect(isAction({ ...validAction, timestamp: '' })).toBe(false);
  });

  it('should return false for invalid timestamp format', () => {
    expect(isAction({ ...validAction, timestamp: 'not-a-date' })).toBe(false);
  });

  it('should return true for various valid timestamp formats', () => {
    expect(isAction({ ...validAction, timestamp: '2025-01-01' })).toBe(true);
    expect(
      isAction({ ...validAction, timestamp: '2025-01-01T10:00:00Z' })
    ).toBe(true);
    expect(isAction({ ...validAction, timestamp: 'January 1, 2025' })).toBe(
      true
    );
  });

  it('should return false for missing required fields', () => {
    const { id, ...withoutId } = validAction;
    expect(isAction(withoutId)).toBe(false);

    const { simulationId, ...withoutSimId } = validAction;
    expect(isAction(withoutSimId)).toBe(false);

    const { agentId, ...withoutAgentId } = validAction;
    expect(isAction(withoutAgentId)).toBe(false);

    const { timestamp, ...withoutTimestamp } = validAction;
    expect(isAction(withoutTimestamp)).toBe(false);

    const { actionType, ...withoutActionType } = validAction;
    expect(isAction(withoutActionType)).toBe(false);

    const { textContent, ...withoutTextContent } = validAction;
    expect(isAction(withoutTextContent)).toBe(false);
  });

  it('should return false for non-string textContent', () => {
    expect(isAction({ ...validAction, textContent: 123 })).toBe(false);
    expect(isAction({ ...validAction, textContent: null })).toBe(false);
  });
});

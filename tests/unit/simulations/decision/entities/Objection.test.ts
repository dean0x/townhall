import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isAction } from '../../../../../src/core/simulation/IAction';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { ValidationError } from '../../../../../src/shared/errors';
import {
  Objection,
  ObjectionSeverity,
} from '../../../../../src/simulations/decision/entities/Objection';
import { Proposal } from '../../../../../src/simulations/decision/entities/Proposal';
import { ProposalIdGenerator } from '../../../../../src/simulations/decision/value-objects/ProposalId';
import { callWithUncheckedArgs } from '../../../../helpers/call-with-unchecked-args';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const crypto = new MockCryptoService();
const params = {
  simulationId: expectOk(SimulationIdGenerator.fromHash('a'.repeat(64))),
  agentId: expectOk(
    AgentIdGenerator.fromString('a1b2c3d4-e5f6-4a2b-8c4d-e5f6a1b2c3d4')
  ),
  timestamp: expectOk(
    TimestampGenerator.fromString('2026-12-04T00:00:00.000Z')
  ),
  targetProposalId: expectOk(ProposalIdGenerator.fromHash('c'.repeat(64))),
  severity: ObjectionSeverity.BLOCKING,
  textContent: ' Cost is too high.\nSet\ta limit. ',
};

const identity = {
  actionType: 'objection',
  agentId: params.agentId,
  severity: 'blocking',
  simulationId: params.simulationId,
  targetProposalId: params.targetProposalId,
  textContent: 'Cost is too high.\nSet\ta limit.',
  timestamp: params.timestamp,
};

describe('Objection.create', () => {
  it('returns a frozen action without resolution state or behavior', () => {
    const objection = expectOk(Objection.create(params, crypto));

    expect(objection).toMatchObject(identity);
    expect(isAction(objection)).toBe(true);
    expect(Object.isFrozen(objection)).toBe(true);
    expect(objection).not.toHaveProperty('resolved');
    expect(objection).not.toHaveProperty('resolve');
  });

  it.each([1, 10_000])('accepts trimmed content of length %i', (length) => {
    const textContent = 'x'.repeat(length);
    const objection = expectOk(
      Objection.create({ ...params, textContent: `\t${textContent}\n` }, crypto)
    );

    expect(objection.textContent).toBe(textContent);
  });

  it.each<[string, keyof typeof params, unknown]>([
    ['absent simulation ID', 'simulationId', undefined],
    ['null simulation ID', 'simulationId', null],
    ['numeric simulation ID', 'simulationId', 123],
    ['object simulation ID', 'simulationId', {}],
    ['malformed simulation ID', 'simulationId', 'abcd'],
    ['absent agent ID', 'agentId', undefined],
    ['null agent ID', 'agentId', null],
    ['numeric agent ID', 'agentId', 123],
    ['object agent ID', 'agentId', {}],
    ['malformed agent ID', 'agentId', 'not-a-uuid'],
    ['absent timestamp', 'timestamp', undefined],
    ['null timestamp', 'timestamp', null],
    ['numeric timestamp', 'timestamp', 123],
    ['object timestamp', 'timestamp', {}],
    ['malformed timestamp', 'timestamp', '2026-12-04'],
    ['absent target proposal ID', 'targetProposalId', undefined],
    ['null target proposal ID', 'targetProposalId', null],
    ['numeric target proposal ID', 'targetProposalId', 123],
    ['object target proposal ID', 'targetProposalId', {}],
    ['malformed target proposal ID', 'targetProposalId', 'abcd'],
    ['empty content', 'textContent', '\t\n '],
    ['long content', 'textContent', 'x'.repeat(10_001)],
    ['content with trailing carriage return', 'textContent', 'Cost.\r'],
    ['content with C1 control', 'textContent', 'Cost\u0085.'],
    ['invalid severity', 'severity', 'warning'],
  ])('returns a validation error for %s', (_name, field, value) => {
    const input =
      value === undefined
        ? Object.fromEntries(
            Object.entries(params).filter(([key]) => key !== field)
          )
        : { ...params, [field]: value };
    const result = callWithUncheckedArgs(Objection.create, Objection, [
      input,
      crypto,
    ]);

    expect(result).toHaveProperty('error.field', field);
    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('hashes only the sorted, normalized identity regardless of input key order', () => {
    const { agentId, simulationId, targetProposalId, textContent, timestamp } =
      identity;
    const normalized = {
      agentId,
      severity: params.severity,
      simulationId,
      targetProposalId,
      textContent,
      timestamp,
    };
    const expected = createHash('sha256')
      .update(JSON.stringify(identity))
      .digest('hex');

    expect(expectOk(Objection.create(params, crypto)).id).toBe(expected);
    expect(expectOk(Objection.create(normalized, crypto)).id).toBe(expected);
  });

  it.each([
    { simulationId: expectOk(SimulationIdGenerator.fromHash('b'.repeat(64))) },
    {
      agentId: expectOk(
        AgentIdGenerator.fromString('b1b2c3d4-e5f6-4a2b-8c4d-e5f6a1b2c3d4')
      ),
    },
    {
      timestamp: expectOk(
        TimestampGenerator.fromString('2026-12-05T00:00:00.000Z')
      ),
    },
    {
      targetProposalId: expectOk(ProposalIdGenerator.fromHash('d'.repeat(64))),
    },
    { severity: ObjectionSeverity.CONCERN },
    { textContent: 'New content' },
  ])('changes the ID if the identity changes: %o', (change) => {
    const original = expectOk(Objection.create(params, crypto));
    const updated = expectOk(
      Objection.create({ ...params, ...change }, crypto)
    );

    expect(updated.id).not.toBe(original.id);
  });

  it('allows an agent to object to their own proposal', () => {
    const proposal = expectOk(
      Proposal.create({ ...params, title: 'Pilot' }, crypto)
    );
    const objection = expectOk(
      Objection.create({ ...params, targetProposalId: proposal.id }, crypto)
    );

    expect(objection.targetProposalId).toBe(proposal.id);
  });
});

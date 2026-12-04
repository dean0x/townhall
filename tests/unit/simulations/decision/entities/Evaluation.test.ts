import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isAction } from '../../../../../src/core/simulation/IAction';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { ValidationError } from '../../../../../src/shared/errors';
import {
  Evaluation,
  EvaluationSentiment,
} from '../../../../../src/simulations/decision/entities/Evaluation';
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
  sentiment: EvaluationSentiment.SUPPORTIVE,
  textContent: ' This can work.\nCheck\tcosts. ',
};

const identity = {
  actionType: 'evaluation',
  agentId: params.agentId,
  sentiment: 'supportive',
  simulationId: params.simulationId,
  targetProposalId: params.targetProposalId,
  textContent: 'This can work.\nCheck\tcosts.',
  timestamp: params.timestamp,
};

describe('Evaluation.create', () => {
  it('returns a frozen action with normalized content', () => {
    const evaluation = expectOk(Evaluation.create(params, crypto));

    expect(evaluation).toMatchObject(identity);
    expect(isAction(evaluation)).toBe(true);
    expect(Object.isFrozen(evaluation)).toBe(true);
  });

  it.each([1, 10_000])('accepts trimmed content of length %i', (length) => {
    const textContent = 'x'.repeat(length);
    const evaluation = expectOk(
      Evaluation.create(
        { ...params, textContent: `\t${textContent}\n` },
        crypto
      )
    );

    expect(evaluation.textContent).toBe(textContent);
  });

  it.each([
    ['empty content', 'textContent', '\t\n '],
    ['long content', 'textContent', 'x'.repeat(10_001)],
    ['content with trailing carriage return', 'textContent', 'Cost.\r'],
    ['content with C1 control', 'textContent', 'Cost\u0085.'],
    ['invalid sentiment', 'sentiment', 'positive'],
  ])('returns a validation error for %s', (_name, field, value) => {
    const result = callWithUncheckedArgs(Evaluation.create, Evaluation, [
      { ...params, [field]: value },
      crypto,
    ]);

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
    expect(expectErr(result).field).toBe(field);
  });

  it('hashes the sorted, normalized identity regardless of input key order', () => {
    const { agentId, simulationId, targetProposalId, textContent, timestamp } =
      identity;
    const normalized = {
      agentId,
      sentiment: params.sentiment,
      simulationId,
      targetProposalId,
      textContent,
      timestamp,
    };
    const expected = createHash('sha256')
      .update(JSON.stringify(identity))
      .digest('hex');

    expect(expectOk(Evaluation.create(params, crypto)).id).toBe(expected);
    expect(expectOk(Evaluation.create(normalized, crypto)).id).toBe(expected);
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
    { sentiment: EvaluationSentiment.CRITICAL },
    { sentiment: EvaluationSentiment.NEUTRAL },
    { textContent: 'New content' },
  ])('changes the ID if the identity changes: %o', (change) => {
    const original = expectOk(Evaluation.create(params, crypto));
    const updated = expectOk(
      Evaluation.create({ ...params, ...change }, crypto)
    );

    expect(updated.id).not.toBe(original.id);
  });

  it('allows an agent to evaluate their own proposal', () => {
    const proposal = expectOk(
      Proposal.create({ ...params, title: 'Pilot' }, crypto)
    );
    const evaluation = expectOk(
      Evaluation.create({ ...params, targetProposalId: proposal.id }, crypto)
    );

    expect(evaluation.targetProposalId).toBe(proposal.id);
  });
});

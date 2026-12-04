import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { isAction } from '../../../../../src/core/simulation/IAction';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { ValidationError } from '../../../../../src/shared/errors';
import { normalizeDecisionText } from '../../../../../src/simulations/decision/entities/actionFields';
import { Proposal } from '../../../../../src/simulations/decision/entities/Proposal';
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
  title: ' Pilot run ',
  textContent: ' Start with one site.\nReview\tresults. ',
  category: ' Operations ',
};

const identity = {
  actionType: 'proposal',
  agentId: params.agentId,
  category: 'Operations',
  simulationId: params.simulationId,
  textContent: 'Start with one site.\nReview\tresults.',
  timestamp: params.timestamp,
  title: 'Pilot run',
};

describe('normalizeDecisionText', () => {
  it('rejects a NaN limit even when the title is valid', () => {
    const result = normalizeDecisionText(params.title, 'title', Number.NaN);

    expect(result).toHaveProperty('error.field', 'title');
    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});

describe('Proposal.create', () => {
  it('returns a frozen action with normalized text', () => {
    const proposal = expectOk(Proposal.create(params, crypto));

    expect(proposal).toMatchObject(identity);
    expect(isAction(proposal)).toBe(true);
    expect(Object.isFrozen(proposal)).toBe(true);
  });

  it.each([1, 200])('accepts a trimmed title of length %i', (length) => {
    const title = 'x'.repeat(length);
    const proposal = expectOk(
      Proposal.create({ ...params, title: ` ${title} ` }, crypto)
    );

    expect(proposal.title).toBe(title);
  });

  it.each([
    ['emoji', '\u{1F600}'.repeat(200)],
    ['base letters and combining marks', 'é'.repeat(100)],
  ])('accepts a title of 200 code points with %s', (_name, title) => {
    const result = Proposal.create({ ...params, title: ` ${title} ` }, crypto);

    expect(result).toHaveProperty('value.title', title);
  });

  it.each([1, 10_000])('accepts trimmed content of length %i', (length) => {
    const textContent = 'x'.repeat(length);
    const proposal = expectOk(
      Proposal.create({ ...params, textContent: `\t${textContent}\n` }, crypto)
    );

    expect(proposal.textContent).toBe(textContent);
  });

  it.each([1, 50])('accepts a trimmed category of length %i', (length) => {
    const category = 'x'.repeat(length);
    const proposal = expectOk(
      Proposal.create({ ...params, category: ` ${category} ` }, crypto)
    );

    expect(proposal.category).toBe(category);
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
    ['empty title', 'title', ' '],
    ['long title', 'title', 'x'.repeat(201)],
    ['title with 201 emoji', 'title', '\u{1F600}'.repeat(201)],
    [
      'title with 201 code points from base letters and combining marks',
      'title',
      `${'é'.repeat(100)}e`,
    ],
    ['title with trailing tab', 'title', 'Pilot\t'],
    ['title with C1 control', 'title', 'Pi\u0085lot'],
    ['empty content', 'textContent', '\t\n '],
    ['long content', 'textContent', 'x'.repeat(10_001)],
    ['content with trailing carriage return', 'textContent', 'Start.\r'],
    ['content with C1 control', 'textContent', 'Start\u0085.'],
    ['non-string content', 'textContent', null],
    ['empty category', 'category', ' '],
    ['long category', 'category', 'x'.repeat(51)],
    ['category with leading newline', 'category', '\nOperations'],
    ['category with C1 control', 'category', 'Oper\u0085ations'],
  ])('returns a validation error for %s', (_name, field, value) => {
    const input =
      value === undefined
        ? Object.fromEntries(
            Object.entries(params).filter(([key]) => key !== field)
          )
        : { ...params, [field]: value };
    const result = callWithUncheckedArgs(Proposal.create, Proposal, [
      input,
      crypto,
    ]);

    expect(result).toHaveProperty('error.field', field);
    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });

  it('hashes the sorted, normalized identity regardless of input key order', () => {
    const { agentId, category, simulationId, textContent, timestamp, title } =
      identity;
    const normalized = {
      agentId,
      category,
      simulationId,
      textContent,
      timestamp,
      title,
    };
    const expected = createHash('sha256')
      .update(JSON.stringify(identity))
      .digest('hex');

    expect(expectOk(Proposal.create(params, crypto)).id).toBe(expected);
    expect(expectOk(Proposal.create(normalized, crypto)).id).toBe(expected);
  });

  it('omits an absent category from the canonical identity', () => {
    const { simulationId, agentId, timestamp, title, textContent } = params;
    const input = { simulationId, agentId, timestamp, title, textContent };
    const canonical = JSON.stringify(identity, [
      'actionType',
      'agentId',
      'simulationId',
      'textContent',
      'timestamp',
      'title',
    ]);
    const expected = createHash('sha256').update(canonical).digest('hex');
    const proposal = expectOk(Proposal.create(input, crypto));

    expect(proposal.category).toBeUndefined();
    expect(proposal.id).toBe(expected);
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
    { title: 'New title' },
    { textContent: 'New content' },
    { category: 'New category' },
  ])('changes the ID if the identity changes: %o', (change) => {
    const original = expectOk(Proposal.create(params, crypto));
    const updated = expectOk(Proposal.create({ ...params, ...change }, crypto));

    expect(updated.id).not.toBe(original.id);
  });

  it('returns a validation error if the crypto service fails', () => {
    const result = Proposal.create(params, {
      hash() {
        throw new Error('Digest unavailable');
      },
    });

    expect(expectErr(result)).toBeInstanceOf(ValidationError);
  });
});

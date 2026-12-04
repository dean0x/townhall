import { describe, expect, it } from 'vitest';
import { RelationshipGraph } from '../../../../../src/core/relationships';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { ValidationError } from '../../../../../src/shared/errors';
import * as decision from '../../../../../src/simulations/decision';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

const crypto = new MockCryptoService();
const timestamp = expectOk(
  TimestampGenerator.fromString('2026-12-04T00:00:00.000Z')
);
const agentId = expectOk(
  AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000001')
);
const config = decision.DEFAULT_DECISION_CONFIG;

function setup(requireNoBlockingObjections = true) {
  expect(decision.ProposalValidator).toBeTypeOf('function');
  const builder = new decision.DecisionRelationshipBuilder(
    new RelationshipGraph(),
    new decision.DecisionRelationshipValidator()
  );
  const validator = new decision.ProposalValidator(builder);
  const empty = expectOk(
    decision.DecisionSimulation.create({
      topic: 'Choose a pilot site',
      createdAt: timestamp,
      cryptoService: crypto,
      config: { ...config, requireNoBlockingObjections },
    })
  );
  const common = { simulationId: empty.id, agentId, timestamp };
  const propose = (title: string) =>
    expectOk(
      decision.Proposal.create(
        { ...common, title, textContent: 'Pilot proposal.' },
        crypto
      )
    );
  const proposal = propose('Site one');
  const other = propose('Site two');
  const sim = expectOk(
    expectOk(empty.recordProposal(proposal)).recordProposal(other)
  );
  const objectTo = (
    severity: decision.ObjectionSeverity,
    targetProposalId = proposal.id
  ) =>
    expectOk(
      decision.Objection.create(
        { ...common, targetProposalId, severity, textContent: 'Check costs.' },
        crypto
      )
    );
  return { builder, validator, empty, common, proposal, other, sim, objectTo };
}

describe('ProposalValidator.validateProposal', () => {
  it('rejects a title equal after trim, NFC, case fold, NFC and whitespace collapse', () => {
    const { validator } = setup();
    const existing = [{ title: 'Café plan' }];
    const candidate = { title: '  CAFÉ   PLAN ', textContent: 'New text.' };

    expect(
      expectErr(validator.validateProposal(candidate, existing, config)).field
    ).toBe('title');
  });

  it.each([
    ['Straße', 'STRASSE'],
    ['ΟΔΟΣ', 'οδοσ'],
    ['ǰ', 'J̌'],
  ])('rejects %j as a duplicate of %j after case fold', (title, recorded) => {
    const { validator } = setup();
    const candidate = { title, textContent: 'New text.' };

    const result = validator.validateProposal(
      candidate,
      [{ title: recorded }],
      config
    );

    expect(expectErr(result).message).toContain('already recorded');
  });

  it('rejects STRAẞE as a duplicate of Straße and STRASSE', () => {
    const { validator } = setup();
    const candidate = { title: 'STRAẞE', textContent: 'New text.' };

    for (const title of ['Straße', 'STRASSE']) {
      const result = validator.validateProposal(candidate, [{ title }], config);

      expect(result.isErr(), title).toBe(true);
      expect(expectErr(result).message).toContain('already recorded');
    }
  });

  it.each([
    { codePoint: 'U+200B', title: 'Si\u200bte one' },
    { codePoint: 'U+202E', title: 'Si\u202ete one' },
  ])('rejects a duplicate title with $codePoint', ({ title }) => {
    const { validator, proposal } = setup();
    const candidate = { title, textContent: 'New text.' };

    const result = validator.validateProposal(candidate, [proposal], config);

    expect(result).toHaveProperty('error.field', 'title');
    expect(expectErr(result).message).toContain('already recorded');
  });

  it('keeps invisible format characters in a valid proposal title', () => {
    const { validator, proposal, common } = setup();
    const title = 'Si\u200bte th\u202eree';
    const candidate = expectOk(
      decision.Proposal.create(
        { ...common, title, textContent: 'New text.' },
        crypto
      )
    );

    const result = validator.validateProposal(candidate, [proposal], config);

    expect(result.isOk()).toBe(true);
    expect(candidate.title).toBe(title);
  });

  it('accepts a title that stays distinct after case fold', () => {
    const { validator } = setup();
    const candidate = { title: 'Straßen', textContent: 'New text.' };

    const result = validator.validateProposal(
      candidate,
      [{ title: 'STRASSE' }],
      config
    );

    expect(result.isOk()).toBe(true);
  });

  it('accepts distinct titles and counts Unicode code points at the configured limit', () => {
    const { validator } = setup();
    const candidate = {
      title: ' 😀 ',
      textContent: ' 😀 ',
      category: ' Sites ',
    };
    const limits = { ...config, maxTitleLength: 1, maxContentLength: 1 };

    expect(
      validator
        .validateProposal(candidate, [{ title: 'Site one' }], limits)
        .isOk()
    ).toBe(true);
  });

  it.each<[string, decision.DecisionSimulationConfig]>([
    ['title', { ...config, maxTitleLength: 1 }],
    ['textContent', { ...config, maxContentLength: 1 }],
    [
      'maxProposals',
      { ...config, maxProposals: 1, minProposalsBeforeVoting: 1 },
    ],
  ])(
    'rejects a proposal above the configured limit for %s',
    (field, limits) => {
      const { validator, proposal, other } = setup();

      expect(
        expectErr(validator.validateProposal(proposal, [other], limits)).field
      ).toBe(field);
    }
  );

  it.each(['maxTitleLength', 'maxContentLength', 'maxProposals'])(
    'rejects a proposal when %s is NaN',
    (field) => {
      const { validator, proposal } = setup();
      const limits = { ...config, [field]: Number.NaN };

      const result = validator.validateProposal(proposal, [], limits);

      expect(result).toHaveProperty('error.field', field);
      expect(expectErr(result)).toBeInstanceOf(ValidationError);
    }
  );

  it.each([
    { field: 'title', length: 201, limits: { maxTitleLength: 1_000 } },
    {
      field: 'textContent',
      length: 10_001,
      limits: { maxContentLength: 20_000 },
    },
  ])(
    'keeps the fixed maximum for $field when the config allows more',
    ({ field, length, limits }) => {
      const { validator, proposal } = setup();

      const result = validator.validateProposal(
        { ...proposal, [field]: 'x'.repeat(length) },
        [],
        { ...config, ...limits }
      );

      expect(result).toHaveProperty('error.field', field);
    }
  );

  it.each([' ', 'a'.repeat(51), '\u0009Sites'])(
    'rejects invalid category %j if present',
    (category) => {
      const { validator, proposal } = setup();

      const result = validator.validateProposal(
        { ...proposal, category },
        [],
        config
      );

      expect(expectErr(result)).toBeInstanceOf(ValidationError);
      expect(expectErr(result).field).toBe('category');
    }
  );

  it('accepts a proposal with no category', () => {
    const { validator, proposal } = setup();

    expect(validator.validateProposal(proposal, [], config).isOk()).toBe(true);
  });
});

describe('ProposalValidator.canVoteOnProposal', () => {
  it('rejects an unrecorded proposal even if no objection exists', () => {
    const { validator, empty, proposal } = setup();

    expect(expectOk(validator.canVoteOnProposal(proposal.id, empty, []))).toBe(
      false
    );
  });

  it('rejects a recorded proposal with an open blocking objection', () => {
    const { validator, proposal, sim, objectTo } = setup();
    const blocked = expectOk(
      sim.recordObjection(objectTo(decision.ObjectionSeverity.BLOCKING))
    );

    expect(
      expectOk(validator.canVoteOnProposal(proposal.id, blocked, []))
    ).toBe(false);
  });

  it('accepts a recorded proposal when its blocking objection has a resolution', () => {
    const { validator, proposal, sim, objectTo } = setup();
    const objection = objectTo(decision.ObjectionSeverity.BLOCKING);
    const blocked = expectOk(sim.recordObjection(objection));
    const resolved = expectOk(
      blocked.resolveObjection(
        objection.id,
        agentId,
        'Costs confirmed.',
        timestamp
      )
    );

    expect(
      expectOk(validator.canVoteOnProposal(proposal.id, resolved, []))
    ).toBe(true);
  });

  it('accepts a recorded proposal with a concern and a blocking objection to a different proposal', () => {
    const { validator, proposal, other, sim, objectTo } = setup();
    const concern = objectTo(decision.ObjectionSeverity.CONCERN);
    const blocker = objectTo(decision.ObjectionSeverity.BLOCKING, other.id);
    const withObjections = expectOk(
      expectOk(sim.recordObjection(concern)).recordObjection(blocker)
    );

    expect(
      expectOk(validator.canVoteOnProposal(proposal.id, withObjections, []))
    ).toBe(true);
  });

  it('accepts a recorded proposal with a blocker when the config permits blocking objections', () => {
    const { validator, proposal, sim, objectTo } = setup(false);
    const blocked = expectOk(
      sim.recordObjection(objectTo(decision.ObjectionSeverity.BLOCKING))
    );

    expect(
      expectOk(validator.canVoteOnProposal(proposal.id, blocked, []))
    ).toBe(true);
  });

  it('rejects a superseded proposal even if it is recorded and has no objections', () => {
    const { builder, validator, proposal, other, sim } = setup();
    const edge = expectOk(
      builder.createRelationship(other, proposal, 'supersedes', [])
    );

    expect(
      expectOk(validator.canVoteOnProposal(proposal.id, sim, [edge]))
    ).toBe(false);
  });
});

describe('ProposalValidator.isSuperseded', () => {
  it('identifies only the target of an incoming supersession edge', () => {
    const { builder, validator, proposal, other } = setup();
    const edge = expectOk(
      builder.createRelationship(other, proposal, 'supersedes', [])
    );
    const dependency = expectOk(
      builder.createRelationship(proposal, other, 'depends_on', [])
    );

    expect(
      expectOk(validator.isSuperseded(proposal.id, [edge, dependency]))
    ).toBe(true);
    expect(expectOk(validator.isSuperseded(other.id, [edge, dependency]))).toBe(
      false
    );
  });
});

describe('Actions on a proposal by its author', () => {
  it('allows the author to evaluate their proposal', () => {
    const { builder, common, proposal, sim } = setup();
    const evaluation = expectOk(
      decision.Evaluation.create(
        {
          ...common,
          targetProposalId: proposal.id,
          sentiment: decision.EvaluationSentiment.SUPPORTIVE,
          textContent: 'Good location.',
        },
        crypto
      )
    );
    const edge = expectOk(
      builder.createRelationship(evaluation, proposal, 'evaluates', [])
    );

    expect(expectOk(sim.recordEvaluation(evaluation)).evaluationIds).toContain(
      edge.fromId
    );
  });

  it('allows the author to object to their proposal', () => {
    const { builder, proposal, sim, objectTo } = setup();
    const objection = objectTo(decision.ObjectionSeverity.BLOCKING);
    const edge = expectOk(
      builder.createRelationship(objection, proposal, 'objects_to', [])
    );

    expect(expectOk(sim.recordObjection(objection)).objections).toEqual([
      expect.objectContaining({
        objectionId: edge.fromId,
        proposalId: proposal.id,
        agentId,
      }),
    ]);
  });
});

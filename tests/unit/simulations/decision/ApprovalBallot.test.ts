import { describe, expect, it } from 'vitest';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import {
  BusinessRuleError,
  ValidationError,
} from '../../../../src/shared/errors';
import { ApprovalBallot } from '../../../../src/simulations/decision/ApprovalBallot';
import { DecisionSimulation } from '../../../../src/simulations/decision/DecisionSimulation';
import {
  DEFAULT_DECISION_CONFIG,
  MAX_DECISION_PROPOSALS,
} from '../../../../src/simulations/decision/DecisionSimulationConfig';
import { Proposal } from '../../../../src/simulations/decision/entities/Proposal';
import { ProposalIdGenerator } from '../../../../src/simulations/decision/value-objects/ProposalId';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

const timestamp = expectOk(
  TimestampGenerator.fromString('2026-12-03T18:29:00.000Z')
);
const agentId = expectOk(
  AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000001')
);
const outsider = expectOk(
  AgentIdGenerator.fromString('00000000-0000-4000-8000-000000000002')
);
const proposalId = expectOk(ProposalIdGenerator.fromHash('a'.repeat(64)));
const otherId = expectOk(ProposalIdGenerator.fromHash('b'.repeat(64)));
const defaults = { agentId, proposalIds: [proposalId], timestamp };
const cryptoService = new MockCryptoService();

function openVote() {
  const sim = expectOk(
    DecisionSimulation.create({
      topic: 'Park design',
      createdAt: timestamp,
      cryptoService,
      config: { ...DEFAULT_DECISION_CONFIG, minProposalsBeforeVoting: 1 },
    })
  );
  const proposal = expectOk(
    Proposal.create(
      {
        agentId,
        simulationId: sim.id,
        timestamp,
        title: 'Garden',
        textContent: 'Plant native trees.',
      },
      cryptoService
    )
  );
  const evaluating = expectOk(sim.recordProposal(proposal));
  return { voting: expectOk(evaluating.transitionToVoting()), proposal };
}

describe('approval ballot', () => {
  it('keeps a frozen copy of the selected proposals', () => {
    const proposalIds = [proposalId, otherId];
    const ballot = expectOk(
      ApprovalBallot.create({ ...defaults, proposalIds })
    );

    proposalIds.pop();

    expect(ballot).toEqual({ ...defaults, proposalIds: [proposalId, otherId] });
    expect(Object.isFrozen(ballot)).toBe(true);
    expect(Object.isFrozen(ballot.proposalIds)).toBe(true);
  });

  it.each([
    { label: 'no proposal', proposalIds: [] },
    { label: 'a repeated proposal', proposalIds: [proposalId, proposalId] },
    {
      label: 'too many proposal IDs',
      proposalIds: Array.from(
        { length: MAX_DECISION_PROPOSALS + 1 },
        (_, index) => index.toString(16).padStart(64, '0')
      ),
    },
  ])('rejects a ballot with $label', ({ proposalIds }) => {
    const error = expectErr(
      ApprovalBallot.create({ ...defaults, proposalIds })
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', 'proposalIds');
  });

  it.each([
    { input: { ...defaults, timestamp: 'yesterday' }, field: 'timestamp' },
    { input: { ...defaults, agentId: 'invalid' }, field: 'agentId' },
    { input: { ...defaults, proposalIds: ['invalid'] }, field: 'proposalIds' },
  ])('rejects a ballot with an invalid $field', ({ input, field }) => {
    const error = expectErr(ApprovalBallot.create(input));

    expect(error).toBeInstanceOf(ValidationError);
    expect(error).toHaveProperty('field', field);
  });

  it('requires a text agent ID without coercion', () => {
    const input = Object.defineProperty({ ...defaults }, 'agentId', {
      value: [agentId],
    });

    expect(expectErr(ApprovalBallot.create(input))).toMatchObject({
      field: 'agentId',
    });
  });

  it('requires a stored timestamp without a call to its getter', () => {
    let reads = 0;
    const input = {
      ...defaults,
      get timestamp() {
        reads += 1;
        return timestamp;
      },
    };

    expect(expectErr(ApprovalBallot.create(input))).toMatchObject({
      field: 'timestamp',
    });
    expect(reads).toBe(0);
  });

  it('requires stored proposal IDs without a call to an entry getter', () => {
    let reads = 0;
    const proposalIds = Object.defineProperty([proposalId], 0, {
      get() {
        reads += 1;
        return proposalId;
      },
    });

    const error = expectErr(
      ApprovalBallot.create({ ...defaults, proposalIds })
    );
    expect(error).toMatchObject({ field: 'proposalIds' });
    expect(reads).toBe(0);
  });

  it('returns a validation error if it cannot read a ballot field', () => {
    const input = Proxy.revocable(defaults, {});
    input.revoke();

    expect(expectErr(ApprovalBallot.create(input.proxy))).toBeInstanceOf(
      ValidationError
    );
  });

  it('rejects a ballot for an unknown proposal', () => {
    const { voting, proposal } = openVote();
    const error = expectErr(
      voting.recordBallot({
        ...defaults,
        proposalIds: [proposal.id, proposalId],
      })
    );

    expect(error).toBeInstanceOf(ValidationError);
    expect(voting.ballots).toEqual([]);
  });

  it('rejects a ballot from an agent that did not join the decision', () => {
    const { voting, proposal } = openVote();
    const error = expectErr(
      voting.recordBallot({
        agentId: outsider,
        proposalIds: [proposal.id],
        timestamp,
      })
    );

    expect(error).toBeInstanceOf(BusinessRuleError);
    expect(voting.ballots).toEqual([]);
  });
});

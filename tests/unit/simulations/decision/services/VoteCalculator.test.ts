import { describe, expect, it, vi } from 'vitest';
import {
  type AgentId,
  AgentIdGenerator,
} from '../../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { GenericVoteCalculator } from '../../../../../src/core/voting';
import { ApprovalBallot } from '../../../../../src/simulations/decision/ApprovalBallot';
import { DecisionVoteCalculator } from '../../../../../src/simulations/decision/services/VoteCalculator';
import { DEFAULT_DECISION_VOTING_RULES } from '../../../../../src/simulations/decision/value-objects/DecisionVotingRules';
import {
  type ProposalId,
  ProposalIdGenerator,
} from '../../../../../src/simulations/decision/value-objects/ProposalId';
import { expectOk } from '../../../../helpers/result-assertions';

const early = expectOk(
  TimestampGenerator.fromString('2026-12-03T18:29:00.000Z')
);
const late = expectOk(
  TimestampGenerator.fromString('2026-12-03T18:30:00.000Z')
);
const first = {
  id: expectOk(ProposalIdGenerator.fromHash('b'.repeat(64))),
  timestamp: early,
};
const second = {
  id: expectOk(ProposalIdGenerator.fromHash('a'.repeat(64))),
  timestamp: late,
};
const third = {
  id: expectOk(ProposalIdGenerator.fromHash('c'.repeat(64))),
  timestamp: late,
};
const alex = agentId('1');
const blair = agentId('2');
const casey = agentId('3');
const defaults = {
  proposals: [first, second],
  ballots: [ballot(alex, first.id), ballot(blair, second.id)],
  participantIds: [alex, blair],
  rules: DEFAULT_DECISION_VOTING_RULES,
  evaluationCounts: new Map<ProposalId, number>(),
};
const calculator = new DecisionVoteCalculator(new GenericVoteCalculator());

function agentId(suffix: string): AgentId {
  return expectOk(
    AgentIdGenerator.fromString(`00000000-0000-4000-8000-00000000000${suffix}`)
  );
}

function ballot(voter: AgentId, ...proposalIds: ProposalId[]): ApprovalBallot {
  return expectOk(
    ApprovalBallot.create({ agentId: voter, proposalIds, timestamp: late })
  );
}

function proposalResult(
  proposalId: ProposalId,
  approvalCount: number,
  approvalPercentage: number
) {
  return { proposalId, approvalCount, approvalPercentage };
}

describe('DecisionVoteCalculator', () => {
  it('gives the core calculator one binary ballot per voter per proposal', () => {
    const core = new GenericVoteCalculator();
    const calculateStatus = vi.spyOn(core, 'calculateStatus');
    const service = new DecisionVoteCalculator(core);
    const input = {
      ...defaults,
      ballots: [ballot(alex, first.id, second.id), ballot(blair, second.id)],
    };

    service.calculateResults(input);

    expect(calculateStatus.mock.calls).toEqual([
      [
        [
          { agentId: alex, timestamp: late, vote: true },
          { agentId: blair, timestamp: late, vote: false },
        ],
        input.participantIds,
        input.rules,
      ],
      [
        [
          { agentId: alex, timestamp: late, vote: true },
          { agentId: blair, timestamp: late, vote: true },
        ],
        input.participantIds,
        input.rules,
      ],
    ]);
  });

  it('counts each approval and selects the proposal with the most approvals', () => {
    const result = calculator.calculateResults({
      ...defaults,
      proposals: [first, second, third],
      ballots: [ballot(alex, first.id, second.id), ballot(blair, second.id)],
    });

    expect(result).toEqual({
      winningProposalId: second.id,
      proposalResults: [
        proposalResult(first.id, 1, 0.5),
        proposalResult(second.id, 2, 1),
        proposalResult(third.id, 0, 0),
      ],
      totalVotes: 2,
      participationRate: 1,
    });
  });

  it.each([
    { countAbstentions: false, share: 1 / 2 },
    { countAbstentions: true, share: 1 / 3 },
  ])(
    'uses the approval denominator for countAbstentions=$countAbstentions',
    ({ countAbstentions, share }) => {
      const result = calculator.calculateResults({
        ...defaults,
        participantIds: [alex, blair, casey],
        rules: {
          ...defaults.rules,
          countAbstentions,
          approvalThreshold: 1 / 3,
        },
      });

      expect(result).toEqual({
        winningProposalId: first.id,
        proposalResults: [
          proposalResult(first.id, 1, share),
          proposalResult(second.id, 1, share),
        ],
        totalVotes: 2,
        participationRate: 2 / 3,
      });
    }
  );

  it.each([
    { requireUnanimity: true, secondApproves: true, winner: first.id },
    { requireUnanimity: true, secondApproves: false, winner: null },
    { requireUnanimity: false, secondApproves: false, winner: first.id },
  ])(
    'selects $winner with unanimity=$requireUnanimity and second approval=$secondApproves',
    ({ requireUnanimity, secondApproves, winner }) => {
      const result = calculator.calculateResults({
        ...defaults,
        ballots: [
          ballot(alex, first.id),
          ballot(blair, secondApproves ? first.id : second.id),
        ],
        rules: { ...defaults.rules, requireUnanimity },
      });

      expect(result.winningProposalId).toBe(winner);
    }
  );

  it.each([false, true])(
    'tallies unanimous approvals from two of three with allowAbstention=%s',
    (allowAbstention) => {
      const result = calculator.calculateResults({
        ...defaults,
        proposals: [first],
        ballots: [ballot(alex, first.id), ballot(blair, first.id)],
        participantIds: [alex, blair, casey],
        rules: {
          ...defaults.rules,
          requireUnanimity: true,
          minimumParticipation: 0.5,
          countAbstentions: false,
          allowAbstention,
        },
      });

      expect(result).toEqual({
        winningProposalId: first.id,
        proposalResults: [proposalResult(first.id, 2, 1)],
        totalVotes: 2,
        participationRate: 2 / 3,
      });
    }
  );

  it('still applies the approval threshold when all cast ballots agree', () => {
    const result = calculator.calculateResults({
      ...defaults,
      ballots: [ballot(alex, first.id)],
      rules: {
        ...defaults.rules,
        requireUnanimity: true,
        countAbstentions: true,
        approvalThreshold: 0.75,
      },
    });

    expect(result.winningProposalId).toBeNull();
  });

  it('selects the earlier proposal in a tie, regardless of ID and input order', () => {
    const result = calculator.calculateResults({
      ...defaults,
      proposals: [second, first],
      evaluationCounts: new Map([[second.id, 3]]),
    });

    expect(result.winningProposalId).toBe(first.id);
  });

  const tiedSecond = { ...second, timestamp: early };

  it.each([
    {
      tieBreaker: 'first_proposed',
      proposals: [first, tiedSecond],
      order: 'last',
    },
    {
      tieBreaker: 'first_proposed',
      proposals: [tiedSecond, first],
      order: 'first',
    },
    {
      tieBreaker: 'most_evaluations',
      proposals: [first, tiedSecond],
      order: 'last',
    },
    {
      tieBreaker: 'most_evaluations',
      proposals: [tiedSecond, first],
      order: 'first',
    },
  ] as const)(
    'selects the lowest ID for $tieBreaker when that ID is $order',
    ({ tieBreaker, proposals }) => {
      const result = calculator.calculateResults({
        ...defaults,
        proposals,
        rules: { ...defaults.rules, tieBreaker },
      });

      expect(result.winningProposalId).toBe(second.id);
    }
  );

  it('selects the most evaluated proposal when approval counts match', () => {
    const result = calculator.calculateResults({
      ...defaults,
      rules: { ...defaults.rules, tieBreaker: 'most_evaluations' },
      evaluationCounts: new Map([[second.id, 1]]),
    });

    expect(result.winningProposalId).toBe(second.id);
  });

  it('uses the earlier proposal when approval and evaluation counts match', () => {
    const result = calculator.calculateResults({
      ...defaults,
      proposals: [second, first],
      rules: { ...defaults.rules, tieBreaker: 'most_evaluations' },
      evaluationCounts: new Map([
        [first.id, 2],
        [second.id, 2],
      ]),
    });

    expect(result.winningProposalId).toBe(first.id);
  });

  it('selects a unanimous proposal at a threshold of one', () => {
    const result = calculator.calculateResults({
      ...defaults,
      ballots: [ballot(alex, second.id), ballot(blair, second.id)],
      rules: { ...defaults.rules, approvalThreshold: 1 },
    });

    expect(result.winningProposalId).toBe(second.id);
  });

  it('includes a proposal at the approval threshold', () => {
    const result = calculator.calculateResults({
      ...defaults,
      proposals: [first],
      ballots: [ballot(alex, first.id)],
      rules: { ...defaults.rules, countAbstentions: true },
    });

    expect(result.winningProposalId).toBe(first.id);
  });

  it('has no winner when every proposal is below the threshold', () => {
    const result = calculator.calculateResults({
      ...defaults,
      rules: { ...defaults.rules, approvalThreshold: 0.75 },
    });

    expect(result.winningProposalId).toBeNull();
  });

  it.each([false, true])(
    'returns zero shares and no winner without ballots (countAbstentions=%s)',
    (countAbstentions) => {
      const result = calculator.calculateResults({
        ...defaults,
        ballots: [],
        rules: { ...defaults.rules, countAbstentions },
      });

      expect(result).toEqual({
        winningProposalId: null,
        proposalResults: [
          proposalResult(first.id, 0, 0),
          proposalResult(second.id, 0, 0),
        ],
        totalVotes: 0,
        participationRate: 0,
      });
    }
  );

  it.each([false, true])(
    'returns finite numbers and no winner without participants (countAbstentions=%s)',
    (countAbstentions) => {
      const result = calculator.calculateResults({
        ...defaults,
        ballots: [ballot(alex, first.id)],
        participantIds: [],
        rules: { ...defaults.rules, countAbstentions },
      });

      expect(result).toEqual({
        winningProposalId: null,
        proposalResults: [
          proposalResult(first.id, 1, countAbstentions ? 0 : 1),
          proposalResult(second.id, 0, 0),
        ],
        totalVotes: 1,
        participationRate: 0,
      });
    }
  );
});

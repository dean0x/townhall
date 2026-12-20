import { describe, expect, it } from 'vitest';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { GenericVoteCalculator } from '../../../../src/core/voting/VoteCalculator';
import {
  MAJORITY_VOTING_RULES,
  validateVotingRules,
} from '../../../../src/core/voting/VotingRules';
import { createCloseVote } from '../../../../src/simulations/debate/CloseVote';
import { ApprovalBallot } from '../../../../src/simulations/decision/ApprovalBallot';
import { DecisionVoteCalculator } from '../../../../src/simulations/decision/services/VoteCalculator';
import { DEFAULT_DECISION_VOTING_RULES } from '../../../../src/simulations/decision/value-objects/DecisionVotingRules';
import { ProposalIdGenerator } from '../../../../src/simulations/decision/value-objects/ProposalId';
import { expectOk } from '../../../helpers/result-assertions';

const participant = (index: number) =>
  expectOk(
    AgentIdGenerator.fromString(
      `d9428888-122b-4d77-8d4d-${String(index).padStart(12, '0')}`
    )
  );
const ada = participant(1);
const bea = participant(2);
const cy = participant(3);
const participants = [ada, bea, cy, participant(4)];
const timestamp = expectOk(
  TimestampGenerator.fromString('2026-12-04T12:00:00.000Z')
);

describe('GenericVoteCalculator with both simulation types', () => {
  it.each([
    { name: 'both checks pass', vote: true, minimum: 0.75, consensus: true },
    { name: 'turnout is too low', vote: true, minimum: 0.8, consensus: false },
    {
      name: 'yes votes are too few',
      vote: false,
      minimum: 0.75,
      consensus: false,
    },
  ])('counts close votes when $name', ({ vote, minimum, consensus }) => {
    const ballots = [
      createCloseVote({ agentId: ada, timestamp, vote: true }),
      createCloseVote({ agentId: bea, timestamp, vote: true }),
      createCloseVote({ agentId: cy, timestamp, vote }),
    ];
    const rules = { ...MAJORITY_VOTING_RULES, minimumParticipation: minimum };

    const status = new GenericVoteCalculator().calculateStatus(
      ballots,
      participants,
      rules
    );

    expect(status).toMatchObject({
      yesVotes: vote ? 3 : 2,
      noVotes: vote ? 0 : 1,
      participationRate: 0.75,
      thresholdMet: minimum === 0.75,
      hasConsensus: consensus,
    });
  });

  const trees = expectOk(ProposalIdGenerator.fromHash('a'.repeat(64)));
  const path = expectOk(ProposalIdGenerator.fromHash('b'.repeat(64)));

  it.each([
    { approvalThreshold: 2 / 3, winner: trees },
    { approvalThreshold: 0.75, winner: null },
  ])(
    'counts approvals at a threshold of $approvalThreshold',
    ({ approvalThreshold, winner }) => {
      const ballot = (agentId: string, proposalIds: readonly string[]) =>
        expectOk(ApprovalBallot.create({ agentId, proposalIds, timestamp }));
      const calculator = new DecisionVoteCalculator(
        new GenericVoteCalculator()
      );

      const result = calculator.calculateResults({
        ballots: [
          ballot(ada, [trees]),
          ballot(bea, [trees]),
          ballot(cy, [path]),
        ],
        proposals: [
          { id: trees, timestamp },
          { id: path, timestamp },
        ],
        participantIds: participants,
        rules: { ...DEFAULT_DECISION_VOTING_RULES, approvalThreshold },
        evaluationCounts: new Map(),
      });

      expect(result).toMatchObject({
        winningProposalId: winner,
        totalVotes: 3,
        participationRate: 0.75,
        proposalResults: [
          { proposalId: trees, approvalCount: 2, approvalPercentage: 2 / 3 },
          { proposalId: path, approvalCount: 1, approvalPercentage: 1 / 3 },
        ],
      });
    }
  );

  it.each([
    {
      name: 'yes, yes, absent',
      votes: [true, true],
      hasConsensus: true,
      winner: trees,
    },
    {
      name: 'yes, no, absent',
      votes: [true, false],
      hasConsensus: false,
      winner: null,
    },
    {
      name: 'yes, yes, yes',
      votes: [true, true, true],
      hasConsensus: true,
      winner: trees,
    },
    { name: 'all absent', votes: [], hasConsensus: false, winner: null },
  ])(
    'agrees on $name; the decision close gate checks participation',
    ({ votes, hasConsensus, winner }) => {
      const eligible = [ada, bea, cy];
      const closeVotes = eligible.flatMap((agentId, index) => {
        const vote = votes[index];
        return vote === undefined
          ? []
          : [createCloseVote({ agentId, timestamp, vote })];
      });
      const rules = {
        requireUnanimity: true,
        allowAbstention: true,
        minimumParticipation: 0,
      };
      const core = new GenericVoteCalculator();

      const status = core.calculateStatus(closeVotes, eligible, rules);
      const result = new DecisionVoteCalculator(core).calculateResults({
        ballots: closeVotes.map(({ agentId, vote }) =>
          expectOk(
            ApprovalBallot.create({
              agentId,
              proposalIds: [vote ? trees : path],
              timestamp,
            })
          )
        ),
        proposals: [
          { id: trees, timestamp },
          { id: path, timestamp },
        ],
        participantIds: eligible,
        rules: {
          ...DEFAULT_DECISION_VOTING_RULES,
          ...rules,
          approvalThreshold: 0.5,
        },
        evaluationCounts: new Map(),
      });

      expect(status.hasConsensus).toBe(hasConsensus);
      expect(result.winningProposalId).toBe(winner);
    }
  );
});

describe.each([
  { name: 'debate', rules: MAJORITY_VOTING_RULES },
  { name: 'decision', rules: DEFAULT_DECISION_VOTING_RULES },
])('VotingRules for $name', ({ rules }) => {
  it('accepts the rules for the simulation type', () => {
    expect(validateVotingRules(rules)).toBeNull();
  });

  it.each([0, 1])('accepts minimum participation of %s', (minimum) => {
    expect(
      validateVotingRules({ ...rules, minimumParticipation: minimum })
    ).toBeNull();
  });

  it.each([-0.01, 1.01])('rejects minimum participation of %s', (minimum) => {
    expect(
      validateVotingRules({ ...rules, minimumParticipation: minimum })
    ).toBe('minimumParticipation must be between 0 and 1');
  });
});

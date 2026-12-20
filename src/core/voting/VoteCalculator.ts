/**
 * ARCHITECTURE: Generic vote calculation service
 * Pattern: Pure functions operating on ballot collections
 * Rationale: Separates calculation logic from storage and entities
 */

import type { AgentId } from '../value-objects/AgentId';
import type { BinaryBallot } from './BaseBallot';
import type {
  VoteStatus,
  VotingPatternAnalysis,
  VotingSummary,
} from './VoteStatus';
import type { VotingRules } from './VotingRules';
import { DEFAULT_VOTING_RULES } from './VotingRules';

function meetsMinimumParticipation(
  count: number,
  participants: number,
  minimum: number
): boolean {
  return (participants > 0 ? count / participants : 0) >= minimum;
}

function majorityThreshold(participants: number): number {
  return Math.floor(participants / 2) + 1;
}

/**
 * Calculate vote results from `BinaryBallot` values without a change to simulation state.
 *
 * For example, pass `CloseVote` ballots or the `BinaryBallot` values for one proposal.
 */
export class GenericVoteCalculator {
  /**
   * Calculate voting status from a collection of ballots.
   * The caller must supply at most one ballot per participant, and only from `participantIds`.
   * This method does not check either condition.
   *
   * @param ballots - Collection of binary votes
   * @param participantIds - All eligible voters
   * @param rules - Rules for consensus calculation
   * @returns Current voting status
   */
  calculateStatus<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[],
    participantIds: readonly AgentId[],
    rules: VotingRules = DEFAULT_VOTING_RULES
  ): VoteStatus {
    const totalParticipants = participantIds.length;
    const totalVotes = ballots.length;

    // Single-pass vote counting: O(n) instead of O(3n)
    let yesVotes = 0;
    for (const ballot of ballots) {
      if (ballot.vote) {
        yesVotes++;
      }
    }
    const noVotes = totalVotes - yesVotes;

    const participationRate =
      totalParticipants > 0 ? totalVotes / totalParticipants : 0;

    const meetsParticipation = meetsMinimumParticipation(
      totalVotes,
      totalParticipants,
      rules.minimumParticipation
    );

    let hasConsensus: boolean;
    let thresholdMet: boolean;

    if (rules.requireUnanimity && rules.allowAbstention) {
      hasConsensus = noVotes === 0 && yesVotes >= 1 && meetsParticipation;
      thresholdMet = meetsParticipation;
    } else if (rules.requireUnanimity) {
      hasConsensus =
        yesVotes === totalParticipants && totalVotes === totalParticipants;
      thresholdMet = hasConsensus;
    } else {
      hasConsensus =
        yesVotes >= majorityThreshold(totalParticipants) && meetsParticipation;
      thresholdMet = meetsParticipation;
    }

    return {
      total: totalVotes,
      required: totalParticipants,
      yesVotes,
      noVotes,
      abstentions: rules.allowAbstention
        ? Math.max(0, totalParticipants - totalVotes)
        : 0,
      hasConsensus,
      thresholdMet,
      participationRate,
    };
  }

  /**
   * Get a summary suitable for display.
   *
   * @param ballots - Collection of binary votes
   * @param participantIds - All eligible voters
   * @returns Voting summary
   */
  getSummary<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[],
    participantIds: readonly AgentId[]
  ): VotingSummary {
    // Reuse calculateStatus which already counts votes in O(n)
    const status = this.calculateStatus(ballots, participantIds);

    return {
      participants: participantIds.length,
      voted: status.total,
      pending: status.required - status.total,
      yesVotes: status.yesVotes,
      noVotes: status.noVotes,
      consensusReached: status.hasConsensus,
    };
  }

  /**
   * Get agents who haven't voted yet.
   *
   * @param ballots - Collection of votes already cast
   * @param participantIds - All eligible voters
   * @returns Agent IDs who haven't voted
   */
  getPendingVoters<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[],
    participantIds: readonly AgentId[]
  ): AgentId[] {
    const votedAgents = new Set(ballots.map((b) => b.agentId));
    return participantIds.filter((id) => !votedAgents.has(id));
  }

  /**
   * Calculate how many more yes votes are needed for consensus.
   * The count includes the votes necessary to meet the participation minimum when that rule applies.
   *
   * @param ballots - Collection of votes already cast
   * @param participantIds - All eligible voters
   * @param rules - Voting rules
   * @returns 0 at consensus, or the number of yes votes needed. Returns -1 if consensus is not possible.
   */
  calculateVotesNeeded<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[],
    participantIds: readonly AgentId[],
    rules: VotingRules = DEFAULT_VOTING_RULES
  ): number {
    const status = this.calculateStatus(ballots, participantIds, rules);

    if (status.hasConsensus) {
      return 0;
    }

    // If unanimity required and there's a no vote, consensus is impossible
    if (rules.requireUnanimity && status.noVotes > 0) {
      return -1;
    }

    if (rules.requireUnanimity && !rules.allowAbstention) {
      return Math.max(0, status.required - status.yesVotes);
    }

    const minimumYesVotes = rules.requireUnanimity
      ? 1
      : majorityThreshold(status.required);
    for (
      let totalVotes = Math.max(status.total, status.noVotes + minimumYesVotes);
      totalVotes <= status.required;
      totalVotes++
    ) {
      if (
        meetsMinimumParticipation(
          totalVotes,
          status.required,
          rules.minimumParticipation
        )
      ) {
        return totalVotes - status.total;
      }
    }
    return -1;
  }

  /**
   * Analyze voting patterns over time.
   *
   * @param ballots - Collection of votes with timestamps
   * @returns Pattern analysis
   */
  analyzePattern<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[]
  ): VotingPatternAnalysis {
    if (ballots.length === 0) {
      return {
        averageVoteTime: 0,
        quickestVote: 0,
        slowestVote: 0,
        voteDistribution: { yes: 0, no: 0, abstain: 0 },
      };
    }

    // Sort by timestamp
    const sorted = [...ballots].sort(
      (a, b) =>
        new Date(a.timestamp).getTime() - new Date(b.timestamp).getTime()
    );

    // Calculate time between votes
    const voteTimes: number[] = [];
    for (let i = 1; i < sorted.length; i++) {
      const current = sorted[i];
      const previous = sorted[i - 1];
      if (current === undefined || previous === undefined) {
        continue;
      }
      voteTimes.push(
        new Date(current.timestamp).getTime() -
          new Date(previous.timestamp).getTime()
      );
    }

    const averageVoteTime =
      voteTimes.length > 0
        ? voteTimes.reduce((sum, t) => sum + t, 0) / voteTimes.length
        : 0;

    // Single-pass vote distribution counting
    let yesCount = 0;
    for (const ballot of ballots) {
      if (ballot.vote) {
        yesCount++;
      }
    }

    return {
      averageVoteTime,
      quickestVote: voteTimes.length > 0 ? Math.min(...voteTimes) : 0,
      slowestVote: voteTimes.length > 0 ? Math.max(...voteTimes) : 0,
      voteDistribution: {
        yes: yesCount,
        no: ballots.length - yesCount,
        abstain: 0,
      },
    };
  }

  /**
   * Check if an agent has already voted.
   *
   * @param agentId - Agent to check
   * @param ballots - Collection of votes
   * @returns true if agent has voted
   */
  hasVoted<TBallot extends BinaryBallot>(
    agentId: AgentId,
    ballots: readonly TBallot[]
  ): boolean {
    return ballots.some((b) => b.agentId === agentId);
  }
}

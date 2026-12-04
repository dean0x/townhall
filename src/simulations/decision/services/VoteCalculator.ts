import type { AgentId } from '../../../core/value-objects/AgentId';
import type { BinaryBallot, GenericVoteCalculator } from '../../../core/voting';
import type { ApprovalBallot } from '../ApprovalBallot';
import type { Proposal } from '../entities/Proposal';
import type {
  DecisionTieBreaker,
  DecisionVotingRules,
} from '../value-objects/DecisionVotingRules';
import type { ProposalId } from '../value-objects/ProposalId';
import type {
  ProposalVoteResult,
  VotingResults,
} from '../value-objects/VotingResults';

type VoteProposal = Pick<Proposal, 'id' | 'timestamp'>;

interface CountedProposal {
  readonly proposal: VoteProposal;
  readonly approvalCount: number;
}

interface DecisionVoteInput {
  readonly proposals: readonly VoteProposal[];
  readonly ballots: readonly ApprovalBallot[];
  readonly participantIds: readonly AgentId[];
  readonly rules: DecisionVotingRules;
  readonly evaluationCounts: ReadonlyMap<ProposalId, number>;
}

/** Tally each proposal in a decision approval vote. */
export class DecisionVoteCalculator {
  constructor(
    private readonly coreCalculator: Pick<
      GenericVoteCalculator,
      'calculateStatus'
    >
  ) {}

  /**
   * Tally one decision. Missing evaluation counts are zero.
   * Unanimity requires every cast ballot to list the proposal. The approval
   * threshold still applies. If abstention is allowed, a missing ballot does
   * not break unanimity. If it is not allowed, every participant must list the
   * proposal because the decision requires all ballots before it can close.
   */
  public calculateResults({
    proposals,
    ballots,
    participantIds,
    rules,
    evaluationCounts,
  }: DecisionVoteInput): VotingResults {
    const totalVotes = ballots.length;
    const participantCount = participantIds.length;
    const denominator = rules.countAbstentions ? participantCount : totalVotes;
    const canSelectWinner = participantCount > 0 && totalVotes > 0;
    const choices = ballots.map(({ agentId, timestamp, proposalIds }) => ({
      approved: new Set(proposalIds),
      yes: { agentId, timestamp, vote: true },
      no: { agentId, timestamp, vote: false },
    }));
    const results = new Map<ProposalId, ProposalVoteResult>();
    let winner: CountedProposal | null = null;

    for (const proposal of proposals) {
      const votes = choices.map<BinaryBallot>(({ approved, yes, no }) =>
        approved.has(proposal.id) ? yes : no
      );
      const { yesVotes: approvalCount } = this.coreCalculator.calculateStatus(
        votes,
        participantIds,
        rules
      );
      const approvalPercentage = ratio(approvalCount, denominator);
      results.set(
        proposal.id,
        Object.freeze({
          proposalId: proposal.id,
          approvalCount,
          approvalPercentage,
        })
      );

      const candidate = { proposal, approvalCount };
      if (
        canSelectWinner &&
        approvalPercentage >= rules.approvalThreshold &&
        (!rules.requireUnanimity || approvalCount === totalVotes) &&
        ranksAhead(candidate, winner, rules.tieBreaker, evaluationCounts)
      ) {
        winner = candidate;
      }
    }

    return Object.freeze({
      winningProposalId: winner?.proposal.id ?? null,
      proposalResults: Object.freeze([...results.values()]),
      totalVotes,
      participationRate: ratio(totalVotes, participantCount),
    });
  }
}

function ratio(count: number, denominator: number): number {
  return denominator === 0 ? 0 : count / denominator;
}

function ranksAhead(
  candidateResult: CountedProposal,
  current: CountedProposal | null,
  tieBreaker: DecisionTieBreaker,
  evaluationCounts: ReadonlyMap<ProposalId, number>
): boolean {
  if (current === null) return true;
  if (candidateResult.approvalCount !== current.approvalCount) {
    return candidateResult.approvalCount > current.approvalCount;
  }
  const candidate = candidateResult.proposal;
  const incumbent = current.proposal;
  if (tieBreaker === 'most_evaluations') {
    const candidateCount = evaluationCounts.get(candidate.id) ?? 0;
    const incumbentCount = evaluationCounts.get(incumbent.id) ?? 0;
    if (candidateCount !== incumbentCount)
      return candidateCount > incumbentCount;
  }

  const candidateTime = Date.parse(candidate.timestamp);
  const incumbentTime = Date.parse(incumbent.timestamp);
  if (candidateTime !== incumbentTime) return candidateTime < incumbentTime;
  return candidate.id < incumbent.id;
}

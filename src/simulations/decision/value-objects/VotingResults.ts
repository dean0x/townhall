import type { ProposalId } from './ProposalId';

/** Approval count and share for one proposal. */
export interface ProposalVoteResult {
  readonly proposalId: ProposalId;
  readonly approvalCount: number;
  /** Fraction from 0 to 1, with the denominator set by countAbstentions. */
  readonly approvalPercentage: number;
}

/** Result of an approval vote. */
export interface VotingResults {
  readonly winningProposalId: ProposalId | null;
  readonly proposalResults: readonly ProposalVoteResult[];
  /** Number of ballots, not number of proposal approvals. */
  readonly totalVotes: number;
  /** Ballots divided by participants, or zero without participants. */
  readonly participationRate: number;
}

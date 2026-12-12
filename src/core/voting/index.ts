/**
 * Generic voting mechanics for all simulation types.
 *
 * This module provides the shared foundation for voting:
 * - BaseBallot: Minimal interface all votes implement
 * - VotingRules: Configuration for consensus calculation
 * - VoteStatus: Current state of voting
 * - GenericVoteCalculator: Pure calculation functions
 *
 * Debate uses `CloseVote` ballots. Decision uses `ApprovalBallot` ballots.
 * The calculator accepts `BinaryBallot` values.
 */

// Ballot types
export {
  type BaseBallot,
  type BinaryBallot,
  isBinaryBallot,
} from './BaseBallot';
// Interfaces
export type {
  IVoteValidator,
  IVotingMechanism,
  VotingContext,
} from './IVotingMechanism';
// Calculator
export { GenericVoteCalculator } from './VoteCalculator';
export type {
  VoteStatus,
  VotingPatternAnalysis,
  VotingSummary,
} from './VoteStatus';
// Rules and status
export {
  DEFAULT_VOTING_RULES,
  MAJORITY_VOTING_RULES,
  type VotingRules,
  validateVotingRules,
} from './VotingRules';

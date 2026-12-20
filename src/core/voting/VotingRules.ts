/**
 * ARCHITECTURE: Configuration for voting behavior
 * Pattern: Value object for voting rules
 * Rationale: Separates voting policy from mechanism
 */

/**
 * Configuration that determines how votes are counted
 * and when consensus is reached.
 */
export interface VotingRules {
  /**
   * If true, a no vote prevents consensus. If abstention is allowed, consensus also requires at least one yes vote and the minimum participation.
   * If abstention is not allowed, every participant must vote yes.
   * If `requireUnanimity` is false, consensus requires both a majority of eligible participants to vote yes and the minimum participation.
   */
  readonly requireUnanimity: boolean;

  /**
   * Minimum percentage of participants who must vote (0-1).
   * E.g., 0.75 means 75% must vote before consensus can be determined.
   */
  readonly minimumParticipation: number;

  /**
   * If true, a participant with no ballot is an abstention. Abstentions count toward neither participation nor yes or no votes.
   * Abstentions do not prevent consensus under unanimity. If false, unanimity requires a yes vote from every participant.
   * This flag does not change consensus under majority rules.
   */
  readonly allowAbstention: boolean;
}

/**
 * Default voting rules: unanimous consent with full participation.
 */
export const DEFAULT_VOTING_RULES: VotingRules = {
  requireUnanimity: true,
  minimumParticipation: 1.0,
  allowAbstention: false,
};

/**
 * Majority voting rules: 50%+1 with minimum 75% participation.
 */
export const MAJORITY_VOTING_RULES: VotingRules = {
  requireUnanimity: false,
  minimumParticipation: 0.75,
  allowAbstention: true,
};

/**
 * Validate voting rules configuration.
 *
 * @param rules - The voting rules to validate
 * @returns null if rules are valid, or an error message string describing the validation failure
 *
 * @example
 * ```typescript
 * const error = validateVotingRules(myRules);
 * if (error) {
 *   console.error(`Invalid rules: ${error}`);
 * }
 * ```
 */
export function validateVotingRules(rules: VotingRules): string | null {
  if (rules.minimumParticipation < 0 || rules.minimumParticipation > 1) {
    return 'minimumParticipation must be between 0 and 1';
  }
  return null;
}

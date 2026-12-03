/**
 * ARCHITECTURE: Decision-specific value object
 * Pattern: String enum for type-safe status tracking
 * Rationale: Defines the lifecycle states of a decision simulation
 */

import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';

/**
 * Decision simulation lifecycle states
 *
 * - GATHERING_PROPOSALS: Initial phase where agents submit proposals
 * - EVALUATING: Proposals are being evaluated and discussed
 * - VOTING: Agents are voting on proposals
 * - DECIDED: A decision has been reached
 * - ABANDONED: Decision process was abandoned without resolution
 */
export enum DecisionStatus {
  GATHERING_PROPOSALS = 'gathering_proposals',
  EVALUATING = 'evaluating',
  VOTING = 'voting',
  DECIDED = 'decided',
  ABANDONED = 'abandoned',
}

export const DECISION_STATUSES = Object.freeze(Object.values(DecisionStatus));

const VALID_TRANSITIONS: Record<DecisionStatus, readonly DecisionStatus[]> = {
  [DecisionStatus.GATHERING_PROPOSALS]: [
    DecisionStatus.EVALUATING,
    DecisionStatus.ABANDONED,
  ],
  [DecisionStatus.EVALUATING]: [
    DecisionStatus.VOTING,
    DecisionStatus.ABANDONED,
  ],
  [DecisionStatus.VOTING]: [DecisionStatus.DECIDED, DecisionStatus.ABANDONED],
  [DecisionStatus.DECIDED]: [],
  [DecisionStatus.ABANDONED]: [],
};

export function isValidDecisionStatus(value: string): value is DecisionStatus {
  return DECISION_STATUSES.some((status) => status === value);
}

export function parseDecisionStatus(
  value: string
): Result<DecisionStatus, ValidationError> {
  if (!isValidDecisionStatus(value)) {
    return err(
      new ValidationError(
        `Invalid decision status: ${value}. Must be one of: ${DECISION_STATUSES.join(', ')}`,
        'decisionStatus'
      )
    );
  }
  return ok(value);
}

/**
 * Valid status transitions for decision simulation
 */
export function canTransitionTo(
  from: DecisionStatus,
  to: DecisionStatus
): boolean {
  return (
    Object.hasOwn(VALID_TRANSITIONS, from) &&
    VALID_TRANSITIONS[from].includes(to)
  );
}

export function getStatusDescription(status: DecisionStatus): string {
  switch (status) {
    case DecisionStatus.GATHERING_PROPOSALS:
      return 'Agents are submitting proposals for consideration';
    case DecisionStatus.EVALUATING:
      return 'Proposals are being evaluated and discussed';
    case DecisionStatus.VOTING:
      return 'Agents are voting on proposals';
    case DecisionStatus.DECIDED:
      return 'A decision has been reached';
    case DecisionStatus.ABANDONED:
      return 'Decision process was abandoned without resolution';
    default: {
      const exhaustiveCheck: never = status;
      return exhaustiveCheck;
    }
  }
}

/**
 * Check if a status is a terminal state (no further transitions possible)
 */
export function isTerminalStatus(status: DecisionStatus): boolean {
  return (
    status === DecisionStatus.DECIDED || status === DecisionStatus.ABANDONED
  );
}

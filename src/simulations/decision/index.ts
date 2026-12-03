/**
 * Decision Simulation Module
 *
 * Self-contained simulation type for group decision-making.
 * Provides value objects, entities, services, and configuration for decision workflows.
 *
 * @example
 * ```typescript
 * import {
 *   DecisionStatus,
 *   ProposalId,
 *   ProposalIdGenerator,
 *   EvaluationId,
 *   ObjectionId,
 *   DecisionTokens,
 * } from './simulations/decision';
 * ```
 */

// Dependency Injection Tokens
export { DecisionTokens } from './tokens';
// Value Objects
export {
  canTransitionTo,
  DECISION_STATUSES,
  DecisionStatus,
  type EvaluationId,
  EvaluationIdGenerator,
  getStatusDescription,
  isTerminalStatus,
  isValidDecisionStatus,
  type ObjectionId,
  ObjectionIdGenerator,
  type ProposalId,
  ProposalIdGenerator,
  parseDecisionStatus,
} from './value-objects';

// Entities (future phases)
// export { Proposal, Evaluation, Objection } from './entities';

// Services (future phases)
// export { ProposalValidator, ConsensusCalculator } from './services';

// Repositories (future phases)
// export type { IProposalRepository, IDecisionRepository } from './repositories';

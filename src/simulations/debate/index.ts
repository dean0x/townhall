/**
 * Debate Simulation Module
 *
 * Self-contained simulation type for structured argumentation.
 * Provides entities, services, and configuration for debate workflows.
 *
 * @example
 * ```typescript
 * import {
 *   DebateSimulation,
 *   Argument,
 *   Rebuttal,
 *   Concession,
 *   ArgumentValidator,
 *   DebateSimulationTypeConfig,
 * } from './simulations/debate';
 * ```
 */

// Voting
export { type CloseVote, createCloseVote, isCloseVote } from './CloseVote';
// Configuration and Registration
export { DebateSimulationTypeConfig, DebateTypeInfo } from './DebateConfig';
// Phases
export {
  canSubmitArguments,
  canVote,
  DebatePhase,
  getNextPhase,
  isDebatePhase,
} from './DebatePhase';
// Simulation
export {
  type CreateSimulationParams,
  DEFAULT_DEBATE_CONFIG,
  DebateSimulation,
  type DebateSimulationConfig,
} from './DebateSimulation';
// Entities
export {
  ARGUMENT_ACTION_TYPE,
  Argument,
  type ArgumentContent,
  type ArgumentMetadata,
  type ArgumentStructure,
  CONCESSION_ACTION_TYPE,
  Concession,
  type ConcessionType,
  type CreateArgumentParams,
  type CreateConcessionParams,
  type CreateRebuttalParams,
  type DeductiveStructure,
  type EmpiricalStructure,
  type Evidence,
  type InductiveStructure,
  REBUTTAL_ACTION_TYPE,
  Rebuttal,
  type RebuttalType,
  VALID_CONCESSION_TYPES,
  VALID_REBUTTAL_TYPES,
} from './entities';
export { registerDebateSimulationType } from './register';
// Repositories
export type { IArgumentRepository, IDebateRepository } from './repositories';
// Services
export {
  type ArgumentRelationship,
  ArgumentValidator,
  RelationshipBuilder,
  type RelationshipChain,
  type RelationType,
  VoteCalculator,
  type VoteStatus,
  type VotingRules,
} from './services';
// Dependency Injection Tokens
export { DebateTokens } from './tokens';
// Value Objects
export {
  ARGUMENT_TYPES,
  type ArgumentId,
  ArgumentIdGenerator,
  ArgumentType,
  canTransitionTo,
  DEBATE_STATUSES,
  DebateStatus,
  getArgumentTypeDescription,
  getStatusDescription,
  isValidArgumentType,
  isValidDebateStatus,
  parseArgumentType,
  parseDebateStatus,
} from './value-objects';

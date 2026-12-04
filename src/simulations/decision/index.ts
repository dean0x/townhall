/** Decision ballot, aggregate, rules, and derived phase. */
export {
  ApprovalBallot,
  type CreateApprovalBallotParams,
} from './ApprovalBallot';
export { type DecisionPhase, phaseOf } from './DecisionPhase';
export {
  type CreateDecisionSimulationParams,
  type DecisionObjectionRecord,
  type DecisionObjectionResolution,
  DecisionSimulation,
} from './DecisionSimulation';
export {
  DEFAULT_DECISION_CONFIG,
  type DecisionSimulationConfig,
  MAX_DECISION_CONTENT_LENGTH,
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PARTICIPANTS,
  MAX_DECISION_PROPOSALS,
  MAX_DECISION_TITLE_LENGTH,
  validateDecisionConfig,
} from './DecisionSimulationConfig';

/** Decision entities and their input fields, action types, and enums. */
export {
  type CreateEvaluationParams,
  type CreateObjectionParams,
  type CreateProposalParams,
  EVALUATION_ACTION_TYPE,
  Evaluation,
  EvaluationSentiment,
  OBJECTION_ACTION_TYPE,
  Objection,
  ObjectionSeverity,
  PROPOSAL_ACTION_TYPE,
  Proposal,
} from './entities';

export type {
  IDecisionRecordRepository,
  IDecisionRepository,
} from './repositories';

export {
  type DecisionActionRef,
  DecisionRelationshipBuilder,
  DecisionRelationshipValidator,
  DecisionVoteCalculator,
  ProposalValidator,
} from './services';

/** Dependency injection tokens for decision simulations. */
export { DecisionTokens } from './tokens';

/** Decision status, relationship types, voting rules, and action IDs. */
export {
  canTransitionTo,
  DECISION_RELATIONSHIP_TYPES,
  DECISION_STATUSES,
  DEFAULT_DECISION_VOTING_RULES,
  type DecisionRelationshipType,
  DecisionStatus,
  type DecisionTieBreaker,
  type DecisionVotingRules,
  type EvaluationId,
  EvaluationIdGenerator,
  getStatusDescription,
  isTerminalStatus,
  isValidDecisionStatus,
  type ObjectionId,
  ObjectionIdGenerator,
  type ProposalId,
  ProposalIdGenerator,
  type ProposalVoteResult,
  parseDecisionStatus,
  type VotingResults,
  validateDecisionVotingRules,
} from './value-objects';

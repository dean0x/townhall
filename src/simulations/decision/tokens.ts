import { createToken } from '../../shared/injection';
import type { Evaluation, Objection, Proposal } from './entities';
import type {
  IDecisionRecordRepository,
  IDecisionRepository,
} from './repositories';
import type {
  DecisionRelationshipBuilder,
  DecisionVoteCalculator,
  ProposalValidator,
} from './services';
import type { EvaluationId, ObjectionId, ProposalId } from './value-objects';

/** Dependency injection tokens for decision ports and services. */
export const DecisionTokens = {
  DecisionRepository: createToken<IDecisionRepository>('DecisionRepository'),
  DecisionProposalRepository: createToken<
    IDecisionRecordRepository<Proposal, ProposalId>
  >('DecisionProposalRepository'),
  DecisionEvaluationRepository: createToken<
    IDecisionRecordRepository<Evaluation, EvaluationId>
  >('DecisionEvaluationRepository'),
  DecisionObjectionRepository: createToken<
    IDecisionRecordRepository<Objection, ObjectionId>
  >('DecisionObjectionRepository'),
  DecisionRelationshipBuilder: createToken<DecisionRelationshipBuilder>(
    'DecisionRelationshipBuilder'
  ),
  DecisionProposalValidator: createToken<ProposalValidator>(
    'DecisionProposalValidator'
  ),
  DecisionVoteCalculator: createToken<DecisionVoteCalculator>(
    'DecisionVoteCalculator'
  ),
} as const;

import { createToken } from '../../shared/injection';
import type {
  DecisionRelationshipBuilder,
  DecisionVoteCalculator,
  ProposalValidator,
} from './services';

/** Dependency injection tokens for decision ports and services. */
export const DecisionTokens = {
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

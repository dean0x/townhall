import { createToken } from '../../shared/injection';
import type { DecisionVoteCalculator } from './services';

/** Dependency injection tokens for decision ports and services. */
export const DecisionTokens = {
  DecisionVoteCalculator: createToken<DecisionVoteCalculator>(
    'DecisionVoteCalculator'
  ),
} as const;

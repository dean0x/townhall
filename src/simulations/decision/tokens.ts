/**
 * ARCHITECTURE: Decision-specific dependency injection tokens
 * Pattern: Simulation-specific tokens separated from shared framework tokens
 * Rationale: Maintains clean layer boundaries - shared/ should not import from simulations/
 */

import { createToken } from '../../shared/injection';

/**
 * Injection tokens for the decision simulation.
 * Keep these separate from shared/tokens.ts to maintain layer boundaries.
 */
export const DecisionTokens = {
  ProposalRepository: createToken<unknown>('DecisionProposalRepository'),
  SimulationRepository: createToken<unknown>('DecisionSimulationRepository'),
  ProposalValidator: createToken<unknown>('DecisionProposalValidator'),
  ConsensusCalculator: createToken<unknown>('DecisionConsensusCalculator'),
} as const;

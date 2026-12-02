/**
 * ARCHITECTURE: Application layer query
 * Pattern: Query represents information request
 * Rationale: Separates read operations from write operations
 */

import type { SimulationId } from '../../core/value-objects/SimulationId';
import type { AgentId } from '../../core/value-objects/AgentId';
import type { ArgumentType } from '../../simulations/debate';

export interface GetDebateHistoryQuery {
  readonly simulationId?: SimulationId; // Optional - defaults to active
  readonly agentFilter?: AgentId;
  readonly typeFilter?: ArgumentType;
  readonly limit?: number;
  readonly includeRelationships?: boolean;
}

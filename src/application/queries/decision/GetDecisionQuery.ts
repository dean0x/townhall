import type { SimulationId } from '../../../core/value-objects/SimulationId';

export interface GetDecisionQuery {
  /** If omitted, read the active decision. */
  readonly simulationId?: SimulationId;
}

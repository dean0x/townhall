import type { SimulationId } from '../../../core/value-objects/SimulationId';

export interface ListProposalsQuery {
  /** If omitted, read the active decision. */
  readonly simulationId?: SimulationId;
}

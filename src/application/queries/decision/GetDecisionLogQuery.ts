import type { SimulationId } from '../../../core/value-objects/SimulationId';

export interface GetDecisionLogQuery {
  readonly simulationId?: SimulationId;
}

import type { SimulationId } from '../../../core/value-objects/SimulationId';

export interface GetProposalEvaluationsQuery {
  /** If omitted, read the active decision. */
  readonly simulationId?: SimulationId;
  /** Full ID or unique prefix. If omitted, return all listed evaluations. */
  readonly proposalRef?: string;
}

import type { NotFoundError, StorageError } from '../../shared/errors';
import type { Result } from '../../shared/result';
import type { SimulationSummary } from '../simulation/ISimulation';
import type { SimulationId } from '../value-objects/SimulationId';

type LookupError = NotFoundError | StorageError;

export type SimulationCatalogEntry =
  | SimulationSummary
  | { readonly id: string; readonly error: LookupError };

/** Read summaries and select the active simulation across all types. */
export interface ISimulationCatalog {
  listSummaries(): Promise<
    Result<readonly SimulationCatalogEntry[], StorageError>
  >;
  getActiveSummary(): Promise<Result<SimulationSummary, LookupError>>;
  switchActive(
    id: SimulationId
  ): Promise<Result<SimulationSummary, LookupError>>;
}

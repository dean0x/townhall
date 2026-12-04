import type { ISimulationRepository } from '../../../core/repositories/ISimulationRepository';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type {
  ConflictError,
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../shared/errors';
import type { Result } from '../../../shared/result';
import type { DecisionSimulation } from '../DecisionSimulation';
import type { DecisionSimulationConfig } from '../DecisionSimulationConfig';
import type { DecisionStatus } from '../value-objects/DecisionStatus';

type DecisionLookupError =
  | NotFoundError
  | StorageError
  | SimulationTypeMismatchError;

export interface IDecisionRepository
  extends ISimulationRepository<
    DecisionSimulation,
    DecisionSimulationConfig,
    DecisionStatus,
    StorageError | ConflictError | SimulationTypeMismatchError
  > {
  /** Create a decision. Return a conflict if the ID already exists. */
  create(
    simulation: DecisionSimulation
  ): Promise<Result<SimulationId, StorageError | ConflictError>>;

  findById(
    id: SimulationId
  ): Promise<Result<DecisionSimulation, DecisionLookupError>>;

  getActive(): Promise<Result<DecisionSimulation, DecisionLookupError>>;
}

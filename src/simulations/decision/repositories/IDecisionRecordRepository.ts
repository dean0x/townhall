import type { IAction } from '../../../core/simulation/IAction';
import type {
  ConflictError,
  NotFoundError,
  StorageError,
} from '../../../shared/errors';
import type { Result } from '../../../shared/result';

/** Store and retrieve proposals, evaluations, or objections by full ID. */
export interface IDecisionRecordRepository<
  TRecord extends IAction<TId>,
  TId extends string,
> {
  /** Save a record. Return a conflict if the ID already exists. */
  save(record: TRecord): Promise<Result<TId, StorageError | ConflictError>>;

  findById(id: TId): Promise<Result<TRecord, NotFoundError | StorageError>>;

  /** Load records for the requested IDs from the decision's ID lists. */
  findByIds(
    ids: readonly TId[]
  ): Promise<Result<ReadonlyMap<TId, TRecord>, StorageError>>;
}

import type { IAction } from '../../../core/simulation/IAction';
import { StorageError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { IDecisionRecordRepository } from '../../../simulations/decision/repositories';

/** Read one batch. Return only the listed records in list order. */
export async function loadListedDecisionRecords<
  TId extends string,
  TRecord extends IAction<TId>,
>(
  repo: Pick<IDecisionRecordRepository<TRecord, TId>, 'findByIds'>,
  ids: readonly TId[]
): Promise<Result<readonly TRecord[], StorageError>> {
  if (ids.length === 0) return ok([]);
  const records = await repo.findByIds(ids);
  if (records.isErr()) return err(records.error);
  const listed: TRecord[] = [];
  for (const id of ids) {
    const record = records.value.get(id);
    if (record?.id !== id) {
      return err(
        new StorageError(
          'Could not read all listed decision records',
          'findByIds'
        )
      );
    }
    listed.push(record);
  }
  return ok(listed);
}

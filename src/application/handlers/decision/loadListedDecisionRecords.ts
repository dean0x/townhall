import type { IAction } from '../../../core/simulation/IAction';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { StorageError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { IDecisionRecordRepository } from '../../../simulations/decision/repositories';

/** Read one batch. Each listed record must belong to this decision. Keep list order. */
export async function loadListedDecisionRecords<
  TId extends string,
  TRecord extends IAction<TId>,
>(
  repo: Pick<IDecisionRecordRepository<TRecord, TId>, 'findByIds'>,
  simulationId: SimulationId,
  ids: readonly TId[]
): Promise<Result<readonly TRecord[], StorageError>> {
  if (ids.length === 0) return ok([]);
  const records = await repo.findByIds(ids);
  if (records.isErr()) return err(records.error);
  const listed: TRecord[] = [];
  for (const id of ids) {
    const record = records.value.get(id);
    if (record?.id !== id || record.simulationId !== simulationId) {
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

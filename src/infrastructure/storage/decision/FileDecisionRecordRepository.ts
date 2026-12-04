import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import {
  ConflictError,
  NotFoundError,
  StorageError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { IDecisionRecordRepository } from '../../../simulations/decision/repositories/IDecisionRecordRepository';
import type { ObjectStorage } from '../ObjectStorage';
import type { DecisionRecordCodec } from './schemas';

const READ_BATCH_SIZE = 32;

function encodeRecord(record: IAction<string>): Record<string, unknown> {
  return { ...record };
}

export class FileDecisionRecordRepository<
  TRecord extends IAction<TId>,
  TId extends string = TRecord['id'],
> implements IDecisionRecordRepository<TRecord, TId>
{
  constructor(
    private readonly storage: Pick<ObjectStorage, 'store' | 'retrieve'>,
    private readonly crypto: Pick<ICryptoService, 'hash'>,
    private readonly codec: DecisionRecordCodec<TRecord>
  ) {}

  public async save(
    record: TRecord
  ): Promise<Result<TId, StorageError | ConflictError>> {
    const stored = await this.storage.store(
      this.codec.type,
      encodeRecord(record),
      {
        exclusive: true,
      }
    );
    if (stored.isErr()) {
      return err(
        stored.error.operation === 'conflict'
          ? new ConflictError(stored.error.message)
          : stored.error
      );
    }
    return ok(record.id);
  }

  public async findById(
    id: TId
  ): Promise<Result<TRecord, NotFoundError | StorageError>> {
    const stored = await this.storage.retrieve(this.codec.type, id);
    if (stored.isErr()) {
      return err(
        stored.error.operation === 'not_found'
          ? new NotFoundError(this.codec.type, id)
          : stored.error
      );
    }
    const { id: fileId, data } = stored.value;
    return this.codec
      .decode(data, this.crypto)
      .andThen((record) =>
        record.id === fileId && record.id === data.id
          ? ok(record)
          : err(
              new StorageError(
                'Decision record ID does not match the file ID',
                'parse'
              )
            )
      );
  }

  public async findByIds(
    ids: readonly TId[]
  ): Promise<Result<ReadonlyMap<TId, TRecord>, StorageError>> {
    const records = new Map<TId, TRecord>();
    for (
      let offset = 0, count = ids.length;
      offset < count;
      offset += READ_BATCH_SIZE
    ) {
      const batch = await Promise.all(
        ids
          .slice(offset, offset + READ_BATCH_SIZE)
          .map((id) => this.findById(id))
      );
      for (const result of batch) {
        if (result.isErr()) {
          return err(
            result.error instanceof NotFoundError
              ? new StorageError(result.error.message, 'not_found')
              : result.error
          );
        }
        records.set(result.value.id, result.value);
      }
    }
    return ok(records);
  }
}

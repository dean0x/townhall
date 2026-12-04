/**
 * ARCHITECTURE: Infrastructure implementation of simulation repository
 * Pattern: Repository with reference management (Git-like HEAD)
 * Rationale: Enforces single active debate constraint via filesystem
 */

import { inject, injectable } from 'tsyringe';
import { SimulationTypeFactory } from '../../core/simulation/SimulationType';
import { AgentIdGenerator } from '../../core/value-objects/AgentId';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../core/value-objects/Timestamp';
import {
  ConflictError,
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
  type ValidationError,
} from '../../shared/errors';
import { err, ok, propagateError, Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import {
  ArgumentIdGenerator,
  type CloseVote,
  createCloseVote,
  DebateSimulation,
  parseDebateStatus,
} from '../../simulations/debate';
import type { IDebateRepository } from '../../simulations/debate/repositories/IDebateRepository';
import { ActiveSimulationRef } from './ActiveSimulationRef';
import type { ObjectStorage } from './ObjectStorage';
import {
  type DebateSimulationData,
  parseStorageData,
  type SimulationData,
  SimulationDataSchema,
} from './schemas';

type LookupError = NotFoundError | StorageError | SimulationTypeMismatchError;
export const SIMULATION_READ_BATCH_SIZE = 32;

export async function readSimulationData(
  storage: Pick<ObjectStorage, 'retrieve' | 'validateId'>,
  id: string
): Promise<Result<SimulationData, NotFoundError | StorageError>> {
  if (storage.validateId(id).isErr()) {
    return err(new NotFoundError('Simulation', id));
  }
  const stored = await storage.retrieve('simulations', id);
  if (stored.isErr()) {
    return err(
      stored.error.operation === 'not_found'
        ? new NotFoundError('Simulation', id)
        : new StorageError(
            `Simulation: ${stored.error.message}`,
            stored.error.operation
          )
    );
  }
  const parsed = parseStorageData(
    SimulationDataSchema,
    stored.value.data,
    'simulation'
  );
  if (parsed.isErr()) return parsed;
  if (parsed.value.id !== id) {
    return err(
      new StorageError('Simulation ID does not match its record', 'deserialize')
    );
  }
  return parsed;
}

export abstract class FileSimulationStore<
  T,
  TType extends SimulationData['type'],
> {
  constructor(
    protected readonly storage: Pick<
      ObjectStorage,
      'store' | 'retrieve' | 'validateId' | 'exists' | 'list' | 'delete'
    >,
    private readonly basePath: string,
    private readonly type: TType
  ) {}

  protected abstract deserialize(
    data: Extract<SimulationData, { type: TType }>
  ): Result<T, StorageError>;

  private matchesType(
    data: SimulationData
  ): data is Extract<SimulationData, { type: TType }> {
    return data.type === this.type;
  }

  public async findById(id: string): Promise<Result<T, LookupError>> {
    const parsed = await readSimulationData(this.storage, id);
    if (parsed.isErr()) return err(parsed.error);
    const data = parsed.value;
    if (!this.matchesType(data)) {
      return err(
        new SimulationTypeMismatchError(
          SimulationTypeFactory.create(this.type),
          SimulationTypeFactory.create(data.type)
        )
      );
    }
    return this.deserialize(data);
  }

  public async getActive(): Promise<Result<T, LookupError>> {
    const ref = await ActiveSimulationRef.read(this.basePath);
    return ref.isErr() ? propagateError(ref) : this.findById(ref.value);
  }

  public async setActive(
    id: SimulationId
  ): Promise<Result<void, NotFoundError | StorageError | ConflictError>> {
    const existsResult = await this.storage.exists('simulations', id);
    if (existsResult.isErr()) {
      return propagateError(existsResult);
    }
    if (!existsResult.value) {
      return err(new NotFoundError('Simulation', id));
    }
    const hasActiveResult = await this.hasActive();
    if (hasActiveResult.isErr()) {
      return propagateError(hasActiveResult);
    }
    if (hasActiveResult.value) {
      return err(new ConflictError('Another simulation is already active'));
    }
    return ActiveSimulationRef.write(this.basePath, id, 'set');
  }

  public async switchActive(
    id: SimulationId
  ): Promise<Result<void, NotFoundError | StorageError>> {
    const existsResult = await this.storage.exists('simulations', id);
    if (existsResult.isErr()) {
      return propagateError(existsResult);
    }
    if (!existsResult.value) {
      return err(new NotFoundError('Simulation', id));
    }
    return ActiveSimulationRef.write(this.basePath, id, 'switch');
  }

  public async hasActive(): Promise<Result<boolean, StorageError>> {
    const ref = await ActiveSimulationRef.read(this.basePath);
    if (ref.isErr()) {
      if (ref.error instanceof NotFoundError) {
        return ok(false);
      }
      return err(ref.error);
    }
    return this.storage.exists('simulations', ref.value);
  }

  public clearActive(
    expectedId: SimulationId
  ): Promise<Result<void, StorageError>> {
    return ActiveSimulationRef.clear(this.basePath, expectedId);
  }

  public async listAll(): Promise<Result<T[], StorageError>> {
    const listed = await this.storage.list('simulations');
    if (listed.isErr()) return propagateError(listed);
    const ids = listed.value;
    const simulations: T[] = [];
    for (
      let offset = 0;
      offset < ids.length;
      offset += SIMULATION_READ_BATCH_SIZE
    ) {
      const batch = await Promise.all(
        ids
          .slice(offset, offset + SIMULATION_READ_BATCH_SIZE)
          .map((id) => this.findById(id))
      );
      for (const result of batch) {
        if (result.isOk()) simulations.push(result.value);
        else if (result.error instanceof StorageError) return err(result.error);
      }
    }
    return ok(simulations);
  }

  public exists(id: SimulationId): Promise<Result<boolean, StorageError>> {
    return this.storage.exists('simulations', id);
  }

  public async delete(
    id: SimulationId
  ): Promise<Result<void, StorageError | SimulationTypeMismatchError>> {
    const found = await this.findById(id);
    if (found.isErr() && !(found.error instanceof NotFoundError)) {
      return err(found.error);
    }
    const cleared = await this.clearActive(id);
    if (cleared.isErr() || found.isErr()) return cleared;
    return this.storage.delete('simulations', id);
  }
}

function parseEntries<T, U>(
  entries: readonly T[],
  parse: (entry: T) => Result<U, ValidationError>
): Result<U[], ValidationError> {
  const values: U[] = [];
  for (const entry of entries) {
    const result = parse(entry);
    if (result.isErr()) return err(result.error);
    values.push(result.value);
  }
  return ok(values);
}

function parseCloseVote(
  data: DebateSimulationData['votesToClose'][number]
): Result<CloseVote, ValidationError> {
  return Result.combine([
    AgentIdGenerator.fromString(data.agentId),
    TimestampGenerator.fromString(data.timestamp),
  ]).map(([agentId, timestamp]) =>
    createCloseVote({
      agentId,
      timestamp,
      vote: data.vote,
      ...(data.reason !== undefined && { reason: data.reason }),
    })
  );
}

@injectable()
export class FileSimulationRepository
  extends FileSimulationStore<DebateSimulation, 'debate'>
  implements IDebateRepository
{
  constructor(
    @inject(Tokens.ObjectStorage.symbol)
    storage: ObjectStorage,
    basePath: string = '.townhall'
  ) {
    super(storage, basePath, 'debate');
  }

  public async save(
    simulation: DebateSimulation
  ): Promise<Result<SimulationId, StorageError>> {
    const data: DebateSimulationData = {
      type: 'debate',
      id: simulation.id,
      topic: simulation.topic,
      createdAt: simulation.createdAt,
      status: simulation.status,
      participantIds: [...simulation.participantIds],
      argumentIds: [...simulation.argumentIds],
      votesToClose: [...simulation.votesToClose],
    };

    const result = await this.storage.store('simulations', data);
    if (result.isErr()) {
      return propagateError(result);
    }

    return ok(simulation.id);
  }

  protected readonly deserialize = FileSimulationRepository.deserialize;

  public static deserialize(
    data: DebateSimulationData
  ): Result<DebateSimulation, StorageError> {
    return Result.combine([
      SimulationIdGenerator.fromHash(data.id),
      TimestampGenerator.fromString(data.createdAt),
      parseDebateStatus(data.status),
      parseEntries(data.participantIds, AgentIdGenerator.fromString),
      parseEntries(data.argumentIds, ArgumentIdGenerator.fromHash),
      parseEntries(data.votesToClose, parseCloseVote),
    ])
      .andThen(([id, createdAt, status, participants, argumentsList, votes]) =>
        DebateSimulation.reconstitute(
          id,
          data.topic,
          createdAt,
          status,
          participants,
          argumentsList,
          votes
        )
      )
      .mapErr((error) => new StorageError(error.message, 'deserialize'));
  }
}

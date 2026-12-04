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
  SimulationDataSchema,
} from './schemas';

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
export class FileSimulationRepository implements IDebateRepository {
  private readonly basePath: string;

  constructor(
    @inject(Tokens.ObjectStorage.symbol)
    private readonly storage: ObjectStorage,
    basePath: string = '.townhall'
  ) {
    this.basePath = basePath;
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

  public async findById(
    id: string
  ): Promise<
    Result<
      DebateSimulation,
      NotFoundError | StorageError | SimulationTypeMismatchError
    >
  > {
    if (this.storage.validateId(id).isErr()) {
      return err(new NotFoundError('Simulation', id));
    }
    return this.readSimulation(id);
  }

  private async readSimulation(
    id: string
  ): Promise<
    Result<
      DebateSimulation,
      NotFoundError | StorageError | SimulationTypeMismatchError
    >
  > {
    const result = await this.storage.retrieve('simulations', id);
    if (result.isErr()) {
      return err(
        result.error.operation === 'not_found'
          ? new NotFoundError('Simulation', id)
          : new StorageError(
              `Simulation: ${result.error.message}`,
              result.error.operation
            )
      );
    }

    return this.deserializeSimulation(id, result.value.data);
  }

  public async getActive(): Promise<
    Result<
      DebateSimulation,
      NotFoundError | StorageError | SimulationTypeMismatchError
    >
  > {
    const ref = await ActiveSimulationRef.read(this.basePath);
    if (ref.isErr()) {
      return propagateError(ref);
    }
    return this.readSimulation(ref.value);
  }

  public async setActive(
    id: SimulationId
  ): Promise<Result<void, NotFoundError | StorageError | ConflictError>> {
    // Verify simulation exists
    const existsResult = await this.storage.exists('simulations', id);
    if (existsResult.isErr()) {
      return propagateError(existsResult);
    }

    if (!existsResult.value) {
      return err(new NotFoundError('Simulation', id));
    }

    // Check if another simulation is already active
    const hasActiveResult = await this.hasActive();
    if (hasActiveResult.isErr()) {
      return propagateError(hasActiveResult);
    }

    if (hasActiveResult.value) {
      return err(new ConflictError('Another debate is already active'));
    }

    return ActiveSimulationRef.write(this.basePath, id, 'set');
  }

  public async switchActive(
    id: SimulationId
  ): Promise<Result<void, NotFoundError | StorageError>> {
    // Verify simulation exists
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

  public async clearActive(): Promise<Result<void, StorageError>> {
    return ActiveSimulationRef.clear(this.basePath);
  }

  public async listAll(): Promise<Result<DebateSimulation[], StorageError>> {
    const listResult = await this.storage.list('simulations');
    if (listResult.isErr()) {
      return propagateError(listResult);
    }

    // PERFORMANCE: Fetch all simulations in parallel instead of sequentially
    const retrievePromises = listResult.value
      .filter((id) => this.storage.validateId(id).isOk())
      .map((id) => this.storage.retrieve('simulations', id));
    const results = await Promise.all(retrievePromises);

    const simulations: DebateSimulation[] = [];
    for (const simResult of results) {
      if (simResult.isErr()) {
        if (simResult.error.operation === 'not_found') continue;
        return err(simResult.error);
      }
      const { id, data } = simResult.value;
      const simulation = this.deserializeSimulation(id, data);
      if (simulation.isErr()) {
        if (simulation.error instanceof SimulationTypeMismatchError) continue;
        return err(simulation.error);
      }
      simulations.push(simulation.value);
    }

    return ok(simulations);
  }

  public async exists(
    id: SimulationId
  ): Promise<Result<boolean, StorageError>> {
    return this.storage.exists('simulations', id);
  }

  public async delete(id: SimulationId): Promise<Result<void, StorageError>> {
    // Clear active reference if this was the active simulation
    const activeResult = await this.getActive();
    if (activeResult.isOk() && activeResult.value.id === id) {
      const clearResult = await this.clearActive();
      if (clearResult.isErr()) {
        return clearResult;
      }
    }

    return this.storage.delete('simulations', id);
  }

  /**
   * Deserializes simulation data from storage
   * ARCHITECTURE: Uses Zod for schema validation at storage boundary
   * Pattern: Parse, don't validate - validates shape before domain logic
   * Returns Result to allow callers to handle corruption gracefully
   */
  private deserializeSimulation(
    expectedId: string,
    rawData: unknown
  ): Result<DebateSimulation, StorageError | SimulationTypeMismatchError> {
    // STEP 1: Schema validation with Zod (parse, don't validate)
    const parseResult = parseStorageData(
      SimulationDataSchema,
      rawData,
      'simulation'
    );
    if (parseResult.isErr()) {
      return propagateError(parseResult);
    }
    const data = parseResult.value;
    if (data.type !== 'debate') {
      return err(
        new SimulationTypeMismatchError(
          SimulationTypeFactory.DEBATE,
          SimulationTypeFactory.create(data.type)
        )
      );
    }

    if (data.id !== expectedId) {
      return err(
        new StorageError(
          'Simulation ID does not match its record',
          'deserialize'
        )
      );
    }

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

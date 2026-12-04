/**
 * ARCHITECTURE: Infrastructure implementation of simulation repository
 * Pattern: Repository with reference management (Git-like HEAD)
 * Rationale: Enforces single active debate constraint via filesystem
 */

import { inject, injectable } from 'tsyringe';
import { SimulationTypeFactory } from '../../core/simulation/SimulationType';
import {
  type AgentId,
  AgentIdGenerator,
} from '../../core/value-objects/AgentId';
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
} from '../../shared/errors';
import { err, ok, propagateError, type Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import {
  type ArgumentId,
  ArgumentIdGenerator,
  type CloseVote,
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
    id: SimulationId
  ): Promise<
    Result<
      DebateSimulation,
      NotFoundError | StorageError | SimulationTypeMismatchError
    >
  > {
    const result = await this.storage.retrieve('simulations', id);
    if (result.isErr()) {
      return err(new NotFoundError('Simulation', id));
    }

    return this.deserializeSimulation(result.value.data);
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
    return this.findById(ref.value);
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
    const retrievePromises = listResult.value.map((id) =>
      this.storage.retrieve('simulations', id)
    );
    const results = await Promise.all(retrievePromises);

    const simulations: DebateSimulation[] = [];
    for (const simResult of results) {
      if (simResult.isOk()) {
        const deserializeResult = this.deserializeSimulation(
          simResult.value.data
        );
        if (deserializeResult.isErr()) {
          const error = deserializeResult.error;
          return err(
            error instanceof SimulationTypeMismatchError
              ? new StorageError('Expected debate data', 'deserialize')
              : error
          );
        }
        simulations.push(deserializeResult.value);
      }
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

    // STEP 2: Domain validation - Validate SimulationId format
    const idResult = SimulationIdGenerator.fromHash(data.id);
    if (idResult.isErr()) {
      return err(
        new StorageError(
          `Invalid simulation ID '${data.id}': ${idResult.error.message}`,
          'deserialize'
        )
      );
    }

    // Domain validation: Validate Timestamp format
    const timestampResult = TimestampGenerator.fromString(data.createdAt);
    if (timestampResult.isErr()) {
      return err(
        new StorageError(
          `Invalid timestamp '${data.createdAt}': ${timestampResult.error.message}`,
          'deserialize'
        )
      );
    }

    // Domain validation: Validate DebateStatus
    const statusResult = parseDebateStatus(data.status);
    if (statusResult.isErr()) {
      return err(
        new StorageError(
          `Invalid status '${data.status}': ${statusResult.error.message}`,
          'deserialize'
        )
      );
    }

    // Domain validation: Validate participant IDs (UUID format)
    const validatedParticipantIds: AgentId[] = [];
    for (const participantId of data.participantIds) {
      const result = AgentIdGenerator.fromString(participantId);
      if (result.isErr()) {
        return err(
          new StorageError(
            `Invalid participant ID '${participantId}': ${result.error.message}`,
            'deserialize'
          )
        );
      }
      validatedParticipantIds.push(result.value);
    }

    // Domain validation: Validate argument IDs (SHA-256 hash format)
    const validatedArgumentIds: ArgumentId[] = [];
    for (const argumentId of data.argumentIds) {
      const result = ArgumentIdGenerator.fromHash(argumentId);
      if (result.isErr()) {
        return err(
          new StorageError(
            `Invalid argument ID '${argumentId}': ${result.error.message}`,
            'deserialize'
          )
        );
      }
      validatedArgumentIds.push(result.value);
    }

    // Reconstitute with validated data
    const reconstituteResult = DebateSimulation.reconstitute(
      idResult.value,
      data.topic,
      timestampResult.value,
      statusResult.value,
      validatedParticipantIds,
      validatedArgumentIds,
      data.votesToClose as CloseVote[]
    );

    // Map domain validation errors to StorageError
    if (reconstituteResult.isErr()) {
      return err(
        new StorageError(
          `Failed to deserialize simulation: ${reconstituteResult.error.message}`,
          'deserialize'
        )
      );
    }

    return ok(reconstituteResult.value);
  }
}

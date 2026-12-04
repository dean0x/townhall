import type {
  ISimulationCatalog,
  SimulationCatalogEntry,
} from '../../core/repositories/ISimulationCatalog';
import type { SimulationSummary } from '../../core/simulation/ISimulation';
import type { SimulationId } from '../../core/value-objects/SimulationId';
import { NotFoundError, type StorageError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { ActiveSimulationRef } from './ActiveSimulationRef';
import { FileDecisionRepository } from './decision/FileDecisionRepository';
import {
  FileSimulationRepository,
  readSimulationData,
  SIMULATION_READ_BATCH_SIZE,
} from './FileSimulationRepository';
import type { ObjectStorage } from './ObjectStorage';

export class FileSimulationCatalog implements ISimulationCatalog {
  constructor(
    private readonly storage: Pick<
      ObjectStorage,
      'list' | 'retrieve' | 'validateId'
    >,
    private readonly basePath: string
  ) {}

  public async listSummaries(): Promise<
    Result<readonly SimulationCatalogEntry[], StorageError>
  > {
    const listed = await this.storage.list('simulations');
    if (listed.isErr()) return err(listed.error);

    const ids = listed.value.filter((id) => this.storage.validateId(id).isOk());
    const entries: SimulationCatalogEntry[] = [];
    for (
      let offset = 0;
      offset < ids.length;
      offset += SIMULATION_READ_BATCH_SIZE
    ) {
      const batch = await Promise.all(
        ids
          .slice(offset, offset + SIMULATION_READ_BATCH_SIZE)
          .map(async (id) => {
            const summary = await this.findSummary(id);
            if (summary.isOk()) return summary.value;
            if (summary.error instanceof NotFoundError) return null;
            return { id, error: summary.error };
          })
      );
      entries.push(...batch.filter((entry) => entry !== null));
    }
    return ok(entries);
  }

  public async getActiveSummary(): Promise<
    Result<SimulationSummary, NotFoundError | StorageError>
  > {
    const ref = await ActiveSimulationRef.read(this.basePath);
    return ref.isErr() ? err(ref.error) : this.findSummary(ref.value);
  }

  public async switchActive(
    id: SimulationId
  ): Promise<Result<SimulationSummary, NotFoundError | StorageError>> {
    const summary = await this.findSummary(id);
    if (summary.isErr()) return summary;
    const written = await ActiveSimulationRef.write(
      this.basePath,
      id,
      'switch'
    );
    return written.isErr() ? err(written.error) : summary;
  }

  private async findSummary(
    id: string
  ): Promise<Result<SimulationSummary, NotFoundError | StorageError>> {
    const parsed = await readSimulationData(this.storage, id);
    if (parsed.isErr()) return err(parsed.error);
    const data = parsed.value;
    const restored =
      data.type === 'debate'
        ? FileSimulationRepository.deserialize(data)
        : FileDecisionRepository.deserialize(data);
    return restored.map((simulation) => ({
      id: simulation.id,
      type: simulation.type,
      topic: simulation.topic,
      status: simulation.status,
      createdAt: simulation.createdAt,
      participantCount: simulation.participantIds.length,
      ...(data.type === 'debate'
        ? { actionCount: data.argumentIds.length }
        : {}),
    }));
  }
}

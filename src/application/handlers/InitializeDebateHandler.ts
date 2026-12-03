/**
 * ARCHITECTURE: Application layer command handler
 * Pattern: Command handler with repository injection
 * Rationale: Orchestrates domain entities and repository operations
 */

import { inject, injectable } from 'tsyringe';
import type { ICryptoService } from '../../core/services/ICryptoService';
import type { SimulationId } from '../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../core/value-objects/Timestamp';
import { ValidationError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import { DebateSimulation } from '../../simulations/debate';
import type { IDebateRepository } from '../../simulations/debate/repositories';
import { DebateTokens } from '../../simulations/debate/tokens';
import type { InitializeDebateCommand } from '../commands/InitializeDebateCommand';
import type { ICommandHandler } from './CommandBus';

export interface InitializeDebateResult {
  readonly simulationId: SimulationId;
  readonly topic: string;
  readonly status: string;
  readonly createdAt: string;
}

@injectable()
export class InitializeDebateHandler
  implements ICommandHandler<InitializeDebateCommand, InitializeDebateResult>
{
  constructor(
    @inject(DebateTokens.SimulationRepository.symbol)
    private readonly simulationRepo: IDebateRepository,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService
  ) {}

  public async handle(
    command: InitializeDebateCommand
  ): Promise<Result<InitializeDebateResult, Error>> {
    // Validate command
    const validationResult = this.validateCommand(command);
    if (validationResult.isErr()) {
      return err(validationResult.error);
    }

    // Create new simulation
    const timestamp = TimestampGenerator.now();
    const simulationResult = DebateSimulation.create({
      topic: command.topic,
      createdAt: timestamp,
      cryptoService: this.cryptoService,
    });

    if (simulationResult.isErr()) {
      return err(simulationResult.error);
    }

    const simulation = simulationResult.value;

    // Save simulation
    const saveResult = await this.simulationRepo.save(simulation);
    if (saveResult.isErr()) {
      return err(saveResult.error);
    }

    // Auto-checkout the new simulation (overwrites any existing active simulation)
    const switchActiveResult = await this.simulationRepo.switchActive(
      simulation.id
    );
    if (switchActiveResult.isErr()) {
      return err(switchActiveResult.error);
    }

    return ok({
      simulationId: simulation.id,
      topic: simulation.topic,
      status: simulation.status,
      createdAt: simulation.createdAt,
    });
  }

  private validateCommand(
    command: InitializeDebateCommand
  ): Result<void, ValidationError> {
    if (!command.topic || command.topic.trim().length === 0) {
      return err(new ValidationError('Topic is required'));
    }

    if (command.topic.length > 500) {
      return err(new ValidationError('Topic cannot exceed 500 characters'));
    }

    return ok(undefined);
  }
}

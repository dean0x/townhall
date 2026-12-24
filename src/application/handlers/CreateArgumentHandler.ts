/**
 * ARCHITECTURE: Application layer command handler for argument creation
 * Pattern: Complex handler with multiple repository interactions
 * Rationale: Orchestrates argument creation with validation and relationships
 */

import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../core/repositories/IAgentRepository';
import type { ICitationRepository } from '../../core/repositories/ICitationRepository';
import type { ICryptoService } from '../../core/services/ICryptoService';
import { TimestampGenerator } from '../../core/value-objects/Timestamp';
import { NotFoundError, ValidationError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import {
  Argument,
  type ArgumentId,
  type ArgumentValidator,
} from '../../simulations/debate';
import type {
  IArgumentRepository,
  IDebateRepository,
} from '../../simulations/debate/repositories';
import { DebateTokens } from '../../simulations/debate/tokens';
import type { CreateArgumentCommand } from '../commands/CreateArgumentCommand';
import {
  isDeductiveStructure,
  isEmpiricalStructure,
  isInductiveStructure,
} from '../utils/structure-guards';
import type { ICommandHandler } from './CommandBus';

export interface CreateArgumentResult {
  readonly argumentId: ArgumentId;
  readonly shortHash: string;
  readonly sequenceNumber: number;
  readonly timestamp: string;
}

@injectable()
export class CreateArgumentHandler
  implements ICommandHandler<CreateArgumentCommand, CreateArgumentResult>
{
  constructor(
    @inject(DebateTokens.SimulationRepository.symbol)
    private readonly simulationRepo: IDebateRepository,
    @inject(DebateTokens.ArgumentRepository.symbol)
    private readonly argumentRepo: IArgumentRepository,
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: IAgentRepository,
    @inject(Tokens.CitationRepository.symbol)
    private readonly citationRepo: ICitationRepository,
    @inject(DebateTokens.ArgumentValidator.symbol)
    private readonly validator: ArgumentValidator,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService
  ) {}

  public async handle(
    command: CreateArgumentCommand
  ): Promise<Result<CreateArgumentResult, Error>> {
    // Get active simulation
    const activeSimulationResult = await this.simulationRepo.getActive();
    if (activeSimulationResult.isErr()) {
      if (!(activeSimulationResult.error instanceof NotFoundError)) {
        return err(activeSimulationResult.error);
      }
      return err(
        new ValidationError('No active debate found. Start a debate first.')
      );
    }

    const simulation = activeSimulationResult.value;

    // Validate agent exists
    const agentResult = await this.agentRepo.findById(command.agentId);
    if (agentResult.isErr()) {
      return err(new NotFoundError('Agent', command.agentId));
    }

    // Validate citations exist (if provided)
    // Note: Citation IDs may be short IDs that need resolution. Store the full IDs.
    const citationIds: string[] = [];
    if (command.citationIds && command.citationIds.length > 0) {
      for (const citationId of command.citationIds) {
        const citationIdString = citationId as string;

        // Try direct lookup first
        let lookupResult = await this.citationRepo.findById(citationId);

        // If not found and looks like a short ID (7-64 chars), try resolving it
        if (
          lookupResult.isErr() &&
          citationIdString.length >= 7 &&
          citationIdString.length < 64
        ) {
          const resolveResult =
            await this.citationRepo.resolveShortId(citationIdString);
          if (resolveResult.isOk()) {
            const resolvedId = resolveResult.value;
            lookupResult = await this.citationRepo.findById(resolvedId);
          }
        }

        // If still not found, return error
        if (lookupResult.isErr()) {
          return err(new NotFoundError('Citation', citationId));
        }
        citationIds.push(lookupResult.value.id);
      }
    }

    // SECURITY: Authorization check - verify agent can participate
    // Note: First-time participants are automatically added, so this check
    // only verifies the agent exists and the debate is active
    if (simulation.status !== 'active') {
      return err(
        new ValidationError(
          `Cannot add arguments to ${simulation.status} debate. Debate must be active.`
        )
      );
    }

    // Validate argument structure
    const structureValidationResult = this.validateArgumentStructure(command);
    if (structureValidationResult.isErr()) {
      return err(structureValidationResult.error);
    }

    // Create argument
    const timestamp = TimestampGenerator.now();
    const sequenceNumber = simulation.getArgumentCount() + 1;

    const argumentResult = Argument.create(
      {
        agentId: command.agentId,
        type: command.type,
        content: command.content,
        simulationId: simulation.id,
        timestamp,
        sequenceNumber,
        citationIds,
      },
      this.cryptoService
    );

    if (argumentResult.isErr()) {
      return err(argumentResult.error);
    }

    const argument = argumentResult.value;

    // Save argument
    const saveResult = await this.argumentRepo.save(argument);
    if (saveResult.isErr()) {
      return err(saveResult.error);
    }

    // Update simulation with new argument and participant
    const updatedSimulation = simulation
      .addParticipant(command.agentId)
      .addArgument(argument.id);

    const updateResult = await this.simulationRepo.save(updatedSimulation);
    if (updateResult.isErr()) {
      return err(updateResult.error);
    }

    return ok({
      argumentId: argument.id,
      shortHash: argument.metadata.shortHash,
      sequenceNumber: argument.metadata.sequenceNumber,
      timestamp: argument.timestamp,
    });
  }

  private validateArgumentStructure(
    command: CreateArgumentCommand
  ): Result<void, ValidationError> {
    // Validate text content
    const textValidation = this.validator.validateTextLength(
      command.content.text
    );
    if (textValidation.isErr()) {
      return textValidation;
    }

    // Validate structure based on type using type guards
    const structure = command.content.structure;

    switch (command.type) {
      case 'deductive':
        if (!isDeductiveStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for deductive argument')
          );
        }
        return this.validator.validateDeductive(structure);
      case 'inductive':
        if (!isInductiveStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for inductive argument')
          );
        }
        return this.validator.validateInductive(structure);
      case 'empirical':
        if (!isEmpiricalStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for empirical argument')
          );
        }
        return this.validator.validateEmpirical(structure);
      default:
        return err(
          new ValidationError(`Invalid argument type: ${command.type}`)
        );
    }
  }
}

/**
 * ARCHITECTURE: Application layer command handler for rebuttals
 * Pattern: Command handler with repository and service injection
 * Rationale: Orchestrates rebuttal creation with validation
 */

import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../core/repositories/IAgentRepository';
import type { ICryptoService } from '../../core/services/ICryptoService';
import { TimestampGenerator } from '../../core/value-objects/Timestamp';
import {
  ConflictError,
  NotFoundError,
  ValidationError,
} from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import {
  type ArgumentId,
  type ArgumentValidator,
  Rebuttal,
  type RelationshipBuilder,
} from '../../simulations/debate';
import type {
  IArgumentRepository,
  IDebateRepository,
} from '../../simulations/debate/repositories';
import { DebateTokens } from '../../simulations/debate/tokens';
import type { SubmitRebuttalCommand } from '../commands/SubmitRebuttalCommand';
import {
  isDeductiveStructure,
  isEmpiricalStructure,
  isInductiveStructure,
} from '../utils/structure-guards';
import type { ICommandHandler } from './CommandBus';

export interface SubmitRebuttalResult {
  readonly argumentId: string;
  readonly shortHash: string;
  readonly targetId: ArgumentId;
  readonly rebuttalType: string;
  readonly timestamp: string;
}

@injectable()
export class SubmitRebuttalHandler
  implements ICommandHandler<SubmitRebuttalCommand, SubmitRebuttalResult>
{
  constructor(
    @inject(DebateTokens.ArgumentRepository.symbol)
    private readonly argumentRepo: IArgumentRepository,
    @inject(DebateTokens.SimulationRepository.symbol)
    private readonly simulationRepo: IDebateRepository,
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: IAgentRepository,
    @inject(DebateTokens.ArgumentValidator.symbol)
    private readonly validator: ArgumentValidator,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService,
    @inject(DebateTokens.RelationshipBuilder.symbol)
    private readonly relationshipBuilder: RelationshipBuilder
  ) {}

  public async handle(
    command: SubmitRebuttalCommand
  ): Promise<Result<SubmitRebuttalResult, Error>> {
    // Get active simulation
    const activeResult = await this.simulationRepo.getActive();
    if (activeResult.isErr()) {
      if (!(activeResult.error instanceof NotFoundError)) {
        return err(activeResult.error);
      }
      return err(new ConflictError('No active debate to submit rebuttal to'));
    }

    const simulation = activeResult.value;

    // Verify target argument exists
    const targetResult = await this.argumentRepo.findById(
      command.targetArgumentId
    );
    if (targetResult.isErr()) {
      return err(
        new NotFoundError('Target argument', command.targetArgumentId)
      );
    }

    const targetArgument = targetResult.value;

    // Verify agent exists
    const agentResult = await this.agentRepo.findById(command.agentId);
    if (agentResult.isErr()) {
      return err(new NotFoundError('Agent', command.agentId));
    }

    // SECURITY: Authorization check - verify agent can participate
    if (simulation.status !== 'active') {
      return err(
        new ValidationError(
          `Cannot submit rebuttal to ${simulation.status} debate. Debate must be active.`
        )
      );
    }

    // SECURITY: Business rule - cannot rebut your own argument
    if (targetArgument.agentId === command.agentId) {
      return err(
        new ValidationError(
          'Cannot rebut your own argument. Rebuttals must target arguments from other agents.'
        )
      );
    }

    // Get sequence number for rebuttal (rebuttals are arguments too)
    const sequenceNumber = simulation.getArgumentCount() + 1;

    // Create rebuttal
    const rebuttalResult = Rebuttal.create(
      {
        agentId: command.agentId,
        type: command.type,
        content: command.content,
        simulationId: simulation.id,
        timestamp: TimestampGenerator.now(),
        targetArgumentId: command.targetArgumentId,
        rebuttalType: command.rebuttalType,
        sequenceNumber,
      },
      this.cryptoService
    );

    if (rebuttalResult.isErr()) {
      return err(rebuttalResult.error);
    }

    const rebuttal = rebuttalResult.value;

    // Validate rebuttal argument structure based on its type using type guards
    const structure = command.content.structure;
    let validationResult: Result<void, ValidationError>;

    switch (command.type) {
      case 'deductive':
        if (!isDeductiveStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for deductive argument')
          );
        }
        validationResult = this.validator.validateDeductive(structure);
        break;
      case 'inductive':
        if (!isInductiveStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for inductive argument')
          );
        }
        validationResult = this.validator.validateInductive(structure);
        break;
      case 'empirical':
        if (!isEmpiricalStructure(structure)) {
          return err(
            new ValidationError('Invalid structure for empirical argument')
          );
        }
        validationResult = this.validator.validateEmpirical(structure);
        break;
      default:
        return err(
          new ValidationError(`Invalid argument type: ${command.type}`)
        );
    }

    if (validationResult.isErr()) {
      return err(validationResult.error);
    }

    // Build relationships
    const relationshipResult =
      this.relationshipBuilder.createRebuttalRelationship(
        rebuttal,
        targetArgument
      );
    if (relationshipResult.isErr()) {
      return err(relationshipResult.error);
    }

    // Save rebuttal
    const saveResult = await this.argumentRepo.saveRebuttal(rebuttal);
    if (saveResult.isErr()) {
      return err(saveResult.error);
    }

    // Add to simulation
    const updatedSimulation = simulation.addArgument(rebuttal.id);
    const updateResult = await this.simulationRepo.save(updatedSimulation);
    if (updateResult.isErr()) {
      return err(updateResult.error);
    }

    return ok({
      argumentId: rebuttal.id,
      shortHash: rebuttal.metadata.shortHash,
      targetId: command.targetArgumentId,
      rebuttalType: command.rebuttalType,
      timestamp: rebuttal.timestamp,
    });
  }
}

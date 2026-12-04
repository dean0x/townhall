/**
 * ARCHITECTURE: Interface layer - Status command
 * Pattern: Simple read command with repository injection
 * Rationale: Shows current simulation context (Git-like status)
 */

import type { Command } from 'commander';
import {
  type DomainError,
  NotFoundError,
  type ValidationError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { IDebateRepository } from '../../../simulations/debate/repositories';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';

export class StatusCommand extends BaseCommand {
  constructor(
    private readonly simulationRepo: IDebateRepository,
    context: CommandContext
  ) {
    super('status', 'Show current simulation context', context);
  }

  protected setupOptions(_command: Command): void {
    // No options needed for status command
  }

  protected validateOptions(): Result<undefined, ValidationError> {
    // No validation needed
    return ok(undefined);
  }

  protected async execute(
    _validatedOptions: undefined
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Retrieving simulation status');

    // Get active simulation
    const activeResult = await this.simulationRepo.getActive();

    if (activeResult.isErr()) {
      if (!(activeResult.error instanceof NotFoundError)) {
        return err(activeResult.error);
      }
      console.log('No simulation checked out.');
      console.log('');
      console.log('To start a new simulation:');
      console.log('  townhall simulate debate <topic>');
      console.log('');
      console.log('To checkout an existing simulation:');
      console.log('  townhall list');
      console.log('  townhall checkout <simulation-id>');
      return ok(undefined);
    }

    const simulation = activeResult.value;

    // Display current simulation status
    console.log('Current simulation:');
    console.log('');
    this.displaySuccess('Checked out', {
      'Simulation ID': simulation.id,
      Topic: simulation.topic,
      Status: simulation.status,
      Participants: simulation.participantIds.length,
      Arguments: simulation.getArgumentCount(),
      Created: new Date(simulation.createdAt).toLocaleString(),
    });

    this.context.logger.info('Status retrieved successfully', {
      simulationId: simulation.id,
    });

    return ok(undefined);
  }
}

/**
 * ARCHITECTURE: Interface layer - Checkout command
 * Pattern: Command adapter with Result-based error handling
 * Rationale: Switches active simulation context (Git-like checkout)
 */

import type { Command } from 'commander';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { type Result, ok, err } from '../../../shared/result';
import { type DomainError, ValidationError } from '../../../shared/errors';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { CheckoutSimulationCommand } from '../../../application/commands/CheckoutSimulationCommand';
import type { CheckoutSimulationResult } from '../../../application/handlers/CheckoutSimulationHandler';
import type { SimulationId } from '../../../core/value-objects/SimulationId';

interface ValidatedCheckoutOptions {
  simulationId: SimulationId;
}

export class CheckoutCommand extends BaseCommand {
  constructor(
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super('checkout', 'Switch to a different simulation', context);
  }

  protected setupOptions(command: Command): void {
    command.argument('<simulation-id>', 'Simulation ID to switch to');
  }

  protected validateOptions(
    rawOptions: unknown
  ): Result<ValidatedCheckoutOptions, ValidationError> {
    // When using argument('<simulation-id>'), Commander passes it as args[0]
    // BaseCommand extracts it as the first parameter
    let simulationId: string;

    if (typeof rawOptions === 'string') {
      simulationId = rawOptions;
    } else if (typeof rawOptions === 'object' && rawOptions !== null) {
      const opts = rawOptions as Record<string, unknown>;
      simulationId =
        typeof opts.simulationId === 'string' ? opts.simulationId : '';
    } else {
      simulationId = '';
    }

    // Validate simulation ID format
    if (!simulationId || simulationId.trim().length === 0) {
      return err(
        new ValidationError('Simulation ID is required', 'simulationId')
      );
    }

    // SimulationId is just a string type alias, so we can use it directly after trimming
    const trimmedId = simulationId.trim() as SimulationId;

    return ok({
      simulationId: trimmedId,
    });
  }

  protected async execute(
    validatedOptions: ValidatedCheckoutOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Checking out simulation', {
      simulationId: validatedOptions.simulationId,
    });

    const command: CheckoutSimulationCommand = {
      simulationId: validatedOptions.simulationId,
    };

    const result = await this.commandBus.execute<
      CheckoutSimulationCommand,
      CheckoutSimulationResult
    >(command, 'CheckoutSimulationCommand');

    if (result.isErr()) {
      return err(result.error as DomainError);
    }

    const checkoutResult = result.value;

    // Display checkout results
    this.displaySuccess(
      `Switched to simulation '${checkoutResult.simulationId}'`,
      {
        Topic: checkoutResult.topic,
        Status: checkoutResult.status,
        Arguments: checkoutResult.argumentCount,
      }
    );

    this.context.logger.info('Checkout completed successfully', {
      simulationId: checkoutResult.simulationId,
      topic: checkoutResult.topic,
    });

    return ok(undefined);
  }
}

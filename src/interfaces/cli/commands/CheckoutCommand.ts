import type { Command } from 'commander';
import { z } from 'zod';
import type { CheckoutSimulationCommand } from '../../../application/commands/CheckoutSimulationCommand';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { SimulationSummary } from '../../../core/simulation/ISimulation';
import { SimulationIdGenerator } from '../../../core/value-objects/SimulationId';
import { DomainError, InternalError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

const checkoutOptions = z.tuple([
  z.string().trim().length(64),
  z.strictObject({}),
]);

export class CheckoutCommand extends BaseCommand {
  protected override readonly optionsSchema = checkoutOptions;

  constructor(
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super('checkout', 'Switch to a different simulation', context);
  }

  protected setupOptions(command: Command): void {
    command.argument('<simulation-id>', 'Simulation ID to switch to');
  }

  protected validateOptions([id]: z.infer<typeof checkoutOptions>) {
    return SimulationIdGenerator.fromHash(id).map((simulationId) => ({
      simulationId,
    }));
  }

  protected async execute(
    command: CheckoutSimulationCommand
  ): Promise<Result<void, DomainError>> {
    const result = await this.commandBus.execute<
      CheckoutSimulationCommand,
      SimulationSummary
    >(command, 'CheckoutSimulationCommand');

    if (result.isErr()) {
      const { error } = result;
      return err(
        error instanceof DomainError
          ? error
          : new InternalError(error.message, error)
      );
    }

    const { id, type, topic, status, actionCount } = result.value;
    this.displaySuccess(`Switched to simulation '${escapeControl(id)}'`, {
      Type: escapeControl(type),
      Topic: escapeControl(topic),
      Status: escapeControl(status),
      ...(type === 'debate' && actionCount !== undefined
        ? { Arguments: actionCount }
        : {}),
    });
    this.context.logger.info('Checkout completed successfully', {
      simulationId: escapeControl(id),
    });
    return ok(undefined);
  }
}

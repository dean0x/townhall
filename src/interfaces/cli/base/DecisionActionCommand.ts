import type { Command } from 'commander';
import { z } from 'zod';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import { DomainError, InternalError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { BaseCommand, type CommandContext } from './BaseCommand';

export const agentIdOption = z.string().transform((value, ctx) => {
  const agentId = AgentIdGenerator.fromString(value);
  if (agentId.isOk()) return agentId.value;
  ctx.addIssue({ code: 'custom', message: agentId.error.message });
  return z.NEVER;
});

export abstract class DecisionActionCommand<
  TCommand,
  TResult,
> extends BaseCommand {
  constructor(
    name: string,
    description: string,
    private readonly route: string,
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super(name, description, context);
  }

  protected setupOptions(command: Command): void {
    command.requiredOption('--agent <id>', 'Agent ID');
  }

  protected async execute(
    command: TCommand
  ): Promise<Result<void, DomainError>> {
    const result = await this.commandBus.execute<TCommand, TResult>(
      command,
      this.route
    );
    if (result.isErr()) {
      const { error } = result;
      return err(
        error instanceof DomainError
          ? error
          : new InternalError(error.message, error)
      );
    }
    this.displayResult(result.value);
    return ok(undefined);
  }

  protected abstract displayResult(result: TResult): void;
}

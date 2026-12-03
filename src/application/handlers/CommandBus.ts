/**
 * ARCHITECTURE: Application layer command bus
 * Pattern: Mediator pattern for command routing
 * Rationale: Decouples command dispatching from handling
 */

import { injectable } from 'tsyringe';
import { InternalError } from '../../shared/errors';
import { err, type Result } from '../../shared/result';
import { constructorName } from './routeName';

export interface ICommandHandler<TCommand, TResult> {
  handle(command: TCommand): Promise<Result<TResult, Error>>;
}

export interface ICommandBus {
  execute<TCommand, TResult>(
    command: TCommand,
    commandName?: string
  ): Promise<Result<TResult, Error>>;
}

@injectable()
export class CommandBus implements ICommandBus {
  private readonly handlers = new Map<
    string,
    ICommandHandler<unknown, unknown>
  >();

  public register<TCommand, TResult>(
    commandName: string,
    handler: ICommandHandler<TCommand, TResult>
  ): void {
    this.handlers.set(commandName, handler);
  }

  public execute<TCommand, TResult>(
    command: TCommand,
    commandName?: string
  ): Promise<Result<TResult, Error>>;
  public async execute(
    command: unknown,
    commandName?: string
  ): Promise<Result<unknown, Error>> {
    const name = commandName || constructorName(command) || 'UnknownCommand';
    const handler = this.handlers.get(name);

    if (!handler) {
      return err(
        new InternalError(`No handler registered for command: ${name}`)
      );
    }

    try {
      return await handler.handle(command);
    } catch (error) {
      return err(
        new InternalError(
          `Command handler failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      );
    }
  }
}

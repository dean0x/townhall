/**
 * ARCHITECTURE: Application layer query bus
 * Pattern: Mediator pattern for query routing
 * Rationale: Separates read operations from commands
 */

import { injectable } from 'tsyringe';
import { InternalError } from '../../shared/errors';
import { err, type Result } from '../../shared/result';
import { constructorName } from './routeName';

export interface IQueryHandler<TQuery, TResult> {
  handle(query: TQuery): Promise<Result<TResult, Error>>;
}

export interface IQueryBus {
  execute<TQuery, TResult>(
    query: TQuery,
    queryName?: string
  ): Promise<Result<TResult, Error>>;
}

@injectable()
export class QueryBus implements IQueryBus {
  private readonly handlers = new Map<
    string,
    IQueryHandler<unknown, unknown>
  >();

  public register<TQuery, TResult>(
    queryName: string,
    handler: IQueryHandler<TQuery, TResult>
  ): void {
    this.handlers.set(queryName, handler);
  }

  public execute<TQuery, TResult>(
    query: TQuery,
    queryName?: string
  ): Promise<Result<TResult, Error>>;
  public async execute(
    query: unknown,
    queryName?: string
  ): Promise<Result<unknown, Error>> {
    const name = queryName || constructorName(query) || 'UnknownQuery';
    const handler = this.handlers.get(name);

    if (!handler) {
      return err(new InternalError(`No handler registered for query: ${name}`));
    }

    try {
      return await handler.handle(query);
    } catch (error) {
      return err(
        new InternalError(
          `Query handler failed: ${error instanceof Error ? error.message : 'Unknown error'}`
        )
      );
    }
  }
}

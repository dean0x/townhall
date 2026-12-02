/**
 * ARCHITECTURE: Application layer command handler
 * Pattern: Command handler with application port injection
 * Rationale: Depends on IStorageInitializer interface, not concrete implementation
 *
 * This handler initializes the repository structure through the application port,
 * maintaining hexagonal architecture principles by avoiding direct infrastructure dependencies.
 */

import { injectable, inject } from 'tsyringe';
import type { Result } from '../../shared/result';
import type { StorageError } from '../../shared/errors';
import type { ICommandHandler } from './CommandBus';
import type { InitializeRepositoryCommand } from '../commands/InitializeRepositoryCommand';
import type { IStorageInitializer } from '../ports/IStorageInitializer';
import { Tokens } from '../../shared/tokens';

@injectable()
export class InitializeRepositoryHandler
  implements ICommandHandler<InitializeRepositoryCommand, void>
{
  constructor(
    @inject(Tokens.StorageInitializer.symbol)
    private readonly storage: IStorageInitializer
  ) {}

  public async handle(
    _command: InitializeRepositoryCommand
  ): Promise<Result<void, StorageError>> {
    // For now, we ignore the force flag since ObjectStorage.initialize()
    // doesn't check if repository already exists
    // TODO: Add existence check if force=false behavior is needed

    return this.storage.initialize();
  }
}

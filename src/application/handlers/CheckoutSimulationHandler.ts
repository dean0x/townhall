import { inject, injectable } from 'tsyringe';
import type { ISimulationCatalog } from '../../core/repositories/ISimulationCatalog';
import type { SimulationSummary } from '../../core/simulation/ISimulation';
import type { NotFoundError, StorageError } from '../../shared/errors';
import type { Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import type { CheckoutSimulationCommand } from '../commands/CheckoutSimulationCommand';
import type { ICommandHandler } from './CommandBus';

@injectable()
export class CheckoutSimulationHandler
  implements ICommandHandler<CheckoutSimulationCommand, SimulationSummary>
{
  constructor(
    @inject(Tokens.SimulationCatalog.symbol)
    private readonly catalog: Pick<ISimulationCatalog, 'switchActive'>
  ) {}

  public handle(
    command: CheckoutSimulationCommand
  ): Promise<Result<SimulationSummary, NotFoundError | StorageError>> {
    return this.catalog.switchActive(command.simulationId);
  }
}

import { z } from 'zod';
import type { GetDecisionResult } from '../../../application/handlers/decision/GetDecisionHandler';
import type { IQueryBus } from '../../../application/handlers/QueryBus';
import type { GetDecisionQuery } from '../../../application/queries/decision';
import type { ISimulationCatalog } from '../../../core/repositories/ISimulationCatalog';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import {
  DomainError,
  InternalError,
  NotFoundError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { IDebateRepository } from '../../../simulations/debate/repositories';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

export class StatusCommand extends BaseCommand {
  protected override readonly optionsSchema = z.tuple([z.strictObject({})]);

  constructor(
    private readonly catalog: Pick<ISimulationCatalog, 'getActiveSummary'>,
    private readonly debateRepo: Pick<IDebateRepository, 'findById'>,
    private readonly queryBus: IQueryBus,
    context: CommandContext
  ) {
    super('status', 'Show current simulation context', context);
  }

  protected setupOptions(): void {}

  protected validateOptions() {
    return ok(undefined);
  }

  protected async execute(): Promise<Result<void, DomainError>> {
    this.context.logger.info('Retrieving simulation status');
    const active = await this.catalog.getActiveSummary();
    if (active.isErr()) {
      if (!(active.error instanceof NotFoundError)) return err(active.error);
      console.log('No simulation checked out.');
      console.log('');
      console.log('To start a new simulation:');
      console.log('  townhall debate <topic>');
      console.log('  townhall decision <topic>');
      console.log('');
      console.log('To checkout an existing simulation:');
      console.log('  townhall list');
      console.log('  townhall checkout <simulation-id>');
      return ok(undefined);
    }

    const { id, type } = active.value;
    if (type === 'decision') return this.showDecision(id);
    if (type === 'debate') return this.showDebate(id);
    return err(
      new InternalError(`No status view for simulation type: ${type}`)
    );
  }

  private async showDecision(
    id: SimulationId
  ): Promise<Result<void, DomainError>> {
    const result = await this.queryBus.execute<
      GetDecisionQuery,
      GetDecisionResult
    >({ simulationId: id }, 'GetDecisionQuery');
    if (result.isErr()) {
      const { error } = result;
      return err(
        error instanceof DomainError
          ? error
          : new InternalError(error.message, error)
      );
    }
    const decision = result.value;
    this.showStatus({
      'Simulation ID': escapeControl(decision.simulationId),
      Topic: escapeControl(decision.topic),
      Status: escapeControl(decision.status),
      Phase: escapeControl(decision.phase ?? 'None'),
      Proposals: decision.proposalCount,
      'Open blocking objections': decision.openBlockingObjectionCount,
      Votes: `${decision.ballotCount} ballots of ${decision.participantCount} participants`,
      ...(decision.winningProposalId === null
        ? {}
        : {
            'Winning proposal': escapeControl(
              decision.winningProposalId.slice(0, 7)
            ),
          }),
    });
    return ok(undefined);
  }

  private async showDebate(
    id: SimulationId
  ): Promise<Result<void, DomainError>> {
    const result = await this.debateRepo.findById(id);
    if (result.isErr()) return err(result.error);
    const simulation = result.value;
    this.showStatus({
      'Simulation ID': escapeControl(simulation.id),
      Topic: escapeControl(simulation.topic),
      Status: escapeControl(simulation.status),
      Participants: simulation.participantIds.length,
      Arguments: simulation.getArgumentCount(),
      Created: new Date(simulation.createdAt).toLocaleString(),
    });
    this.context.logger.info('Status retrieved successfully', {
      simulationId: simulation.id,
    });
    return ok(undefined);
  }

  private showStatus(details: Record<string, unknown>): void {
    console.log('Current simulation:');
    console.log('');
    this.displaySuccess('Checked out', details);
  }
}

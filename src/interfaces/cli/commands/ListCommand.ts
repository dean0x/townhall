import { z } from 'zod';
import type { ISimulationCatalog } from '../../../core/repositories/ISimulationCatalog';
import type { SimulationSummary } from '../../../core/simulation/ISimulation';
import {
  type DomainError,
  NotFoundError,
  StorageError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

export class ListCommand extends BaseCommand {
  protected override readonly optionsSchema = z.tuple([z.strictObject({})]);

  constructor(
    private readonly catalog: Pick<
      ISimulationCatalog,
      'getActiveSummary' | 'listSummaries'
    >,
    context: CommandContext
  ) {
    super('list', 'List all simulations', context);
  }

  protected setupOptions(): void {}

  protected validateOptions() {
    return ok(undefined);
  }

  protected async execute(): Promise<Result<void, DomainError>> {
    const listed = await this.catalog.listSummaries();
    if (listed.isErr()) return err(listed.error);

    const active = await this.catalog.getActiveSummary();
    if (active.isErr() && !(active.error instanceof NotFoundError)) {
      console.warn(`Warning: ${escapeControl(active.error.message)}`);
    }
    const activeId = active.isOk() ? active.value.id : null;
    const entries = listed.value;
    if (entries.length === 0) {
      console.log('No simulations found.');
      console.log('');
      console.log('To start a new simulation:');
      console.log('  townhall simulate debate <topic>');
      console.log('  townhall simulate decision <topic>');
      return ok(undefined);
    }

    const summaries = entries
      .filter((entry): entry is SimulationSummary => !('error' in entry))
      .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));
    console.log('Simulations:');
    console.log('');
    for (const summary of summaries) {
      this.displaySummary(summary, summary.id === activeId);
    }
    if (summaries.some(({ id }) => id === activeId)) {
      console.log('* = checked out');
      console.log('');
    }

    let incomplete = false;
    for (const entry of entries) {
      if ('error' in entry) {
        incomplete = true;
        console.error(
          `❌ ${escapeControl(entry.id)}: ${escapeControl(entry.error.message)}`
        );
      }
    }
    if (incomplete) {
      return err(
        new StorageError('Some simulations could not be listed.', 'list')
      );
    }
    return ok(undefined);
  }

  private displaySummary(summary: SimulationSummary, active: boolean): void {
    const { id, type, topic, status, participantCount, createdAt } = summary;
    const { actionCount } = summary;
    const marker = active ? '* ' : '  ';
    let statusEmoji = '⚪';
    if (status === 'active') statusEmoji = '🟢';
    if (status === 'closed') statusEmoji = '🔴';
    console.log(`${marker}${statusEmoji} ${escapeControl(id)}`);
    console.log(`   Topic: ${escapeControl(topic)}`);
    const argumentsDetail =
      type === 'debate' && actionCount !== undefined
        ? ` | Arguments: ${actionCount}`
        : '';
    console.log(
      `   Type: ${escapeControl(type)} | Status: ${escapeControl(status)}${argumentsDetail} | Participants: ${participantCount}`
    );
    console.log(`   Created: ${new Date(createdAt).toLocaleString()}`);
    console.log('');
  }
}

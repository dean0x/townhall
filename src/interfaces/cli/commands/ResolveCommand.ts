import type { Command } from 'commander';
import { z } from 'zod';
import type { ResolveObjectionCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { ResolveObjectionResult } from '../../../application/handlers/decision';
import { ok } from '../../../shared/result';
import type { CommandContext } from '../base/BaseCommand';
import {
  agentIdOption,
  DecisionActionCommand,
} from '../base/DecisionActionCommand';
import { escapeControl } from '../output/escape';

const optionsSchema = z.tuple([
  z
    .object({ agent: agentIdOption, objection: z.string(), note: z.string() })
    .strict(),
]);

export class ResolveCommand extends DecisionActionCommand<
  ResolveObjectionCommand,
  ResolveObjectionResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'resolve',
      'Resolve an objection',
      'ResolveObjectionCommand',
      commandBus,
      context
    );
  }

  protected override setupOptions(command: Command): void {
    super.setupOptions(command);
    command
      .requiredOption('--objection <ref>', 'Objection ID or prefix')
      .requiredOption('--note <text>', 'Resolution note');
  }

  protected validateOptions([{ agent, objection, note }]: z.infer<
    typeof optionsSchema
  >) {
    return ok<ResolveObjectionCommand>({
      agentId: agent,
      objectionRef: objection,
      note,
    });
  }

  protected displayResult({ objectionId }: ResolveObjectionResult): void {
    this.displaySuccess('Objection resolved', {
      ID: escapeControl(objectionId),
    });
  }
}

import type { Command } from 'commander';
import { z } from 'zod';
import type { RaiseObjectionCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { RaiseObjectionResult } from '../../../application/handlers/decision';
import { ok } from '../../../shared/result';
import { ObjectionSeverity } from '../../../simulations/decision';
import type { CommandContext } from '../base/BaseCommand';
import {
  agentIdOption,
  DecisionActionCommand,
} from '../base/DecisionActionCommand';
import { escapeControl } from '../output/escape';

const optionsSchema = z.tuple([
  z
    .object({
      agent: agentIdOption,
      proposal: z.string(),
      severity: z.enum(ObjectionSeverity),
      content: z.string(),
    })
    .strict(),
]);

export class ObjectCommand extends DecisionActionCommand<
  RaiseObjectionCommand,
  RaiseObjectionResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'object',
      'Raise an objection to a proposal',
      'RaiseObjectionCommand',
      commandBus,
      context
    );
  }

  protected override setupOptions(command: Command): void {
    super.setupOptions(command);
    command
      .requiredOption('--proposal <ref>', 'Proposal ID or prefix')
      .requiredOption('--severity <severity>', 'blocking or concern')
      .requiredOption('--content <text>', 'Objection text');
  }

  protected validateOptions([{ agent, proposal, severity, content }]: z.infer<
    typeof optionsSchema
  >) {
    return ok<RaiseObjectionCommand>({
      agentId: agent,
      proposalRef: proposal,
      severity,
      textContent: content,
    });
  }

  protected displayResult({ objectionId }: RaiseObjectionResult): void {
    this.displaySuccess('Objection recorded', {
      ID: escapeControl(objectionId),
    });
  }
}

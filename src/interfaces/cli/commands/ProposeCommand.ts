import type { Command } from 'commander';
import { z } from 'zod';
import type { SubmitProposalCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { SubmitProposalResult } from '../../../application/handlers/decision';
import { ok } from '../../../shared/result';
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
      title: z.string(),
      content: z.string(),
      category: z.string().optional(),
    })
    .strict(),
]);

export class ProposeCommand extends DecisionActionCommand<
  SubmitProposalCommand,
  SubmitProposalResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'propose',
      'Submit a proposal to the active decision',
      'SubmitProposalCommand',
      commandBus,
      context
    );
  }

  protected override setupOptions(command: Command): void {
    super.setupOptions(command);
    command
      .requiredOption('--title <title>', 'Proposal title')
      .requiredOption('--content <text>', 'Proposal text')
      .option('--category <category>', 'Proposal category');
  }

  protected validateOptions([{ agent, title, content, category }]: z.infer<
    typeof optionsSchema
  >) {
    return ok<SubmitProposalCommand>({
      agentId: agent,
      title,
      textContent: content,
      ...(category === undefined ? {} : { category }),
    });
  }

  protected displayResult({
    proposalId,
    title,
    status,
  }: SubmitProposalResult): void {
    this.displaySuccess('Proposal submitted', {
      Proposal: escapeControl(title),
      ID: escapeControl(proposalId),
      Status: escapeControl(status),
    });
  }
}

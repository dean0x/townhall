import type { Command } from 'commander';
import { z } from 'zod';
import type { CastApprovalVoteCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { CastApprovalVoteResult } from '../../../application/handlers/decision';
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
      proposal: z
        .array(z.string(), { error: 'At least one --proposal is required' })
        .min(1),
    })
    .strict(),
]);

export class ApproveCommand extends DecisionActionCommand<
  CastApprovalVoteCommand,
  CastApprovalVoteResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'approve',
      'Cast an approval ballot',
      'CastApprovalVoteCommand',
      commandBus,
      context
    );
  }

  protected override setupOptions(command: Command): void {
    super.setupOptions(command);
    command.option(
      '--proposal <ref...>',
      'Proposal IDs or prefixes (required; repeat for more proposals)'
    );
  }

  protected validateOptions([{ agent, proposal }]: z.infer<
    typeof optionsSchema
  >) {
    return ok<CastApprovalVoteCommand>({
      agentId: agent,
      proposalRefs: proposal,
    });
  }

  protected displayResult({ proposalTitles }: CastApprovalVoteResult): void {
    this.displaySuccess('Approval vote recorded', {
      Proposals: proposalTitles.map((title) => escapeControl(title)).join(', '),
    });
  }
}

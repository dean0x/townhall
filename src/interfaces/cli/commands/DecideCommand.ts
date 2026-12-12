import { z } from 'zod';
import type { FinalizeDecisionCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { FinalizeDecisionResult } from '../../../application/handlers/decision';
import { ok } from '../../../shared/result';
import type { CommandContext } from '../base/BaseCommand';
import {
  agentIdOption,
  DecisionActionCommand,
} from '../base/DecisionActionCommand';
import { escapeControl } from '../output/escape';

const optionsSchema = z.tuple([z.object({ agent: agentIdOption }).strict()]);

export class DecideCommand extends DecisionActionCommand<
  FinalizeDecisionCommand,
  FinalizeDecisionResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'decide',
      'Close the vote and record the result',
      'FinalizeDecisionCommand',
      commandBus,
      context
    );
  }

  protected validateOptions([{ agent }]: z.infer<typeof optionsSchema>) {
    return ok<FinalizeDecisionCommand>({ agentId: agent });
  }

  protected displayResult(result: FinalizeDecisionResult): void {
    if (result.winningProposalId === null) {
      console.log('No decision');
    } else {
      console.log(
        `${escapeControl(result.winnerTitle)} (${escapeControl(result.winningProposalId.slice(0, 7))}) — ${result.approvalCount}/${result.participantCount} approvals`
      );
    }
    if (result.warning !== undefined) {
      console.warn(`Warning: ${escapeControl(result.warning)}`);
    }
  }
}

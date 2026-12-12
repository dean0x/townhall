import type { Command } from 'commander';
import { z } from 'zod';
import type { SubmitEvaluationCommand } from '../../../application/commands/decision';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { SubmitEvaluationResult } from '../../../application/handlers/decision';
import { ok } from '../../../shared/result';
import { EvaluationSentiment } from '../../../simulations/decision';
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
      sentiment: z.enum(EvaluationSentiment),
      content: z.string(),
    })
    .strict(),
]);

export class EvaluateCommand extends DecisionActionCommand<
  SubmitEvaluationCommand,
  SubmitEvaluationResult
> {
  protected override readonly optionsSchema = optionsSchema;

  constructor(commandBus: ICommandBus, context: CommandContext) {
    super(
      'evaluate',
      'Evaluate a proposal',
      'SubmitEvaluationCommand',
      commandBus,
      context
    );
  }

  protected override setupOptions(command: Command): void {
    super.setupOptions(command);
    command
      .requiredOption('--proposal <ref>', 'Proposal ID or prefix')
      .requiredOption(
        '--sentiment <sentiment>',
        'supportive, critical or neutral'
      )
      .requiredOption('--content <text>', 'Evaluation text');
  }

  protected validateOptions([{ agent, proposal, sentiment, content }]: z.infer<
    typeof optionsSchema
  >) {
    return ok<SubmitEvaluationCommand>({
      agentId: agent,
      proposalRef: proposal,
      sentiment,
      textContent: content,
    });
  }

  protected displayResult({ evaluationId }: SubmitEvaluationResult): void {
    this.displaySuccess('Evaluation submitted', {
      ID: escapeControl(evaluationId),
    });
  }
}

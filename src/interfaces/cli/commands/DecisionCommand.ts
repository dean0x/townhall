import type { Command } from 'commander';
import { z } from 'zod';
import type { CreateDecisionCommand } from '../../../application/commands/decision/CreateDecisionCommand';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { CreateDecisionResult } from '../../../application/handlers/decision/CreateDecisionHandler';
import { DomainError, InternalError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { hasControlChars } from '../../../shared/text';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

const MAX_TOPIC_LENGTH = 500;

const decisionOptions = z.tuple([
  z
    .string()
    .refine(
      (topic) => !hasControlChars(topic),
      'Topic must not contain control characters'
    )
    .trim()
    .refine(
      (topic) =>
        topic.length > 0 &&
        topic.length <= 2 * MAX_TOPIC_LENGTH &&
        Array.from(topic).length <= MAX_TOPIC_LENGTH,
      `Topic must have 1 to ${MAX_TOPIC_LENGTH} characters`
    ),
  z.strictObject({
    minProposals: z
      .string()
      .regex(/^\d+$/, 'Proposal minimum must be an integer')
      .transform(Number)
      .pipe(z.int())
      .optional(),
  }),
]);

export class DecisionCommand extends BaseCommand {
  protected override readonly optionsSchema = decisionOptions;

  constructor(
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super('decision', 'Start a decision simulation', context);
  }

  protected setupOptions(command: Command): void {
    command
      .argument('<topic>', 'The decision topic')
      .option(
        '--min-proposals <n>',
        'Minimum number of proposals before voting'
      );
  }

  protected validateOptions([topic, { minProposals }]: z.infer<
    typeof decisionOptions
  >) {
    return ok<CreateDecisionCommand>(
      minProposals === undefined
        ? { topic }
        : { topic, minProposalsBeforeVoting: minProposals }
    );
  }

  protected async execute(
    command: CreateDecisionCommand
  ): Promise<Result<void, DomainError>> {
    const result = await this.commandBus.execute<
      CreateDecisionCommand,
      CreateDecisionResult
    >(command, 'CreateDecisionCommand');
    if (result.isErr()) {
      const { error } = result;
      return err(
        error instanceof DomainError
          ? error
          : new InternalError(error.message, error)
      );
    }

    const decision = result.value;
    this.displaySuccess('Decision simulation started', {
      ID: escapeControl(decision.simulationId),
      Topic: escapeControl(decision.topic),
      Status: escapeControl(decision.status),
      Created: new Date(decision.createdAt).toLocaleString(),
    });
    return ok(undefined);
  }
}

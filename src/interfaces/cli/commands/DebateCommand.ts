import type { Command } from 'commander';
import { z } from 'zod';
import type { InitializeDebateCommand } from '../../../application/commands/InitializeDebateCommand';
import type { ICommandBus } from '../../../application/handlers/CommandBus';
import type { InitializeDebateResult } from '../../../application/handlers/InitializeDebateHandler';
import {
  DomainError,
  InternalError,
  ValidationError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

const debateOptions = z.tuple([
  z.string(),
  z.strictObject({ maxRounds: z.string().optional() }),
]);

interface ValidatedDebateOptions {
  topic: string;
  maxRounds: number;
}

export class DebateCommand extends BaseCommand {
  protected override readonly optionsSchema = debateOptions;

  constructor(
    private readonly commandBus: ICommandBus,
    context: CommandContext
  ) {
    super('debate', 'Start a new debate simulation', context);
  }

  protected setupOptions(command: Command): void {
    command
      .argument('<topic>', 'The debate topic')
      .option('--max-rounds <number>', 'Maximum number of debate rounds', '10');
  }

  protected validateOptions([topic, options]: z.infer<
    typeof debateOptions
  >): Result<ValidatedDebateOptions, ValidationError> {
    // Validate topic
    if (topic.trim().length === 0) {
      return err(new ValidationError('Topic cannot be empty', 'topic'));
    }

    if (topic.length > 500) {
      return err(
        new ValidationError('Topic must be less than 500 characters', 'topic')
      );
    }

    // Validate maxRounds
    const maxRounds = parseInt(options.maxRounds || '10', 10);
    if (Number.isNaN(maxRounds) || maxRounds < 1 || maxRounds > 100) {
      return err(
        new ValidationError(
          'Max rounds must be a number between 1 and 100',
          'maxRounds'
        )
      );
    }

    return ok({
      topic: topic.trim(),
      maxRounds,
    });
  }

  protected async execute(
    validatedOptions: ValidatedDebateOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Starting debate simulation', {
      topic: validatedOptions.topic,
      maxRounds: validatedOptions.maxRounds,
    });

    const command: InitializeDebateCommand = {
      topic: validatedOptions.topic,
    };

    const result = await this.commandBus.execute<
      InitializeDebateCommand,
      InitializeDebateResult
    >(command, 'InitializeDebateCommand');

    if (result.isErr()) {
      const { error } = result;
      return err(
        error instanceof DomainError
          ? error
          : new InternalError(error.message, error)
      );
    }

    const debate = result.value;
    this.displaySuccess('Debate simulation started', {
      ID: escapeControl(debate.simulationId),
      Topic: escapeControl(debate.topic),
      Status: escapeControl(debate.status),
      'Max Rounds': validatedOptions.maxRounds,
      Created: new Date(debate.createdAt).toLocaleString(),
    });

    this.context.logger.info('Debate simulation started successfully', {
      simulationId: debate.simulationId,
      status: debate.status,
    });

    return ok(undefined);
  }
}

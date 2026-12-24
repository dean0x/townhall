/**
 * ARCHITECTURE: Interface layer - Trace command
 * Pattern: Query command with tree visualization
 * Rationale: Displays argument lineage and response chains
 */

import type { Command } from 'commander';
import { z } from 'zod';
import type {
  ArgumentNode,
  GetArgumentChainResult,
} from '../../../application/handlers/GetArgumentChainHandler';
import type { IQueryBus } from '../../../application/handlers/QueryBus';
import type { GetArgumentChainQuery } from '../../../application/queries/GetArgumentChainQuery';
import type { DomainError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { ArgumentId } from '../../../simulations/debate';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';

const depthError = 'Depth must be a whole number from 1 to 100';
const traceOptions = z.tuple([
  z.string().trim().min(1, 'Argument ID is required'),
  z.strictObject({
    depth: z
      .string()
      .trim()
      .regex(/^\d+$/, depthError)
      .transform(Number)
      .pipe(z.int(depthError).min(1, depthError).max(100, depthError)),
  }),
]);

interface ValidatedTraceOptions {
  argumentId: ArgumentId;
  maxDepth: number;
}

export class TraceCommand extends BaseCommand {
  protected override readonly optionsSchema = traceOptions;

  constructor(
    private readonly queryBus: IQueryBus,
    context: CommandContext
  ) {
    super('trace', 'Trace argument response chain', context);
  }

  protected setupOptions(command: Command): void {
    command
      .argument(
        '<argument-id>',
        'Argument ID (full hash or short hash) to trace'
      )
      .option('--depth <number>', 'Maximum depth to traverse', '5');
  }

  protected validateOptions([argumentId, { depth }]: z.infer<
    typeof traceOptions
  >): Result<ValidatedTraceOptions, ValidationError> {
    return ok({ argumentId: argumentId as ArgumentId, maxDepth: depth });
  }

  protected async execute(
    validatedOptions: ValidatedTraceOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Tracing argument chain', {
      argumentId: validatedOptions.argumentId,
      maxDepth: validatedOptions.maxDepth,
    });

    const query: GetArgumentChainQuery = {
      rootArgumentId: validatedOptions.argumentId,
      maxDepth: validatedOptions.maxDepth,
      includeMetadata: true,
    };

    const result = await this.queryBus.execute<
      GetArgumentChainQuery,
      GetArgumentChainResult
    >(query, 'GetArgumentChainQuery');

    if (result.isErr()) {
      return err(result.error as DomainError);
    }

    const { root, totalArguments, maxDepthReached } = result.value;

    // Display trace header
    console.log('');
    console.log(`Argument Chain: ${root.argument.metadata.shortHash}`);
    console.log(
      `Total arguments: ${totalArguments} | Max depth: ${maxDepthReached}`
    );
    console.log('');

    // Display tree
    this.displayTree(root, '', true);

    console.log('');

    this.context.logger.info('Argument chain traced successfully', {
      argumentId: root.argument.id,
      totalArguments,
      maxDepthReached,
    });

    return ok(undefined);
  }

  private displayTree(
    node: ArgumentNode,
    prefix: string,
    isLast: boolean
  ): void {
    const marker = isLast ? '└── ' : '├── ';
    const extension = isLast ? '    ' : '│   ';

    const shortHash = node.argument.metadata.shortHash;
    const agentId = node.metadata?.agentId || node.argument.agentId;
    const type = node.metadata?.type || node.argument.type;
    const created = new Date(node.argument.timestamp).toLocaleString();

    // Get the conclusion or text summary
    const { structure, text } = node.argument.content;
    let summary = '';
    if ('conclusion' in structure && structure.conclusion) {
      summary = structure.conclusion;
    } else if ('generalization' in structure && structure.generalization) {
      summary = structure.generalization;
    } else if ('claim' in structure && structure.claim) {
      summary = structure.claim;
    } else if (text) {
      summary = text;
    }

    // Truncate summary if too long
    if (summary.length > 60) {
      summary = `${summary.substring(0, 57)}...`;
    }

    console.log(
      `${prefix}${marker}[${shortHash}] ${agentId.substring(0, 8)} (${type})`
    );
    console.log(`${prefix}${extension}${summary}`);
    console.log(`${prefix}${extension}${created}`);

    // Display children
    const children = node.children || [];
    children.forEach((child, index) => {
      const isLastChild = index === children.length - 1;
      this.displayTree(child, prefix + extension, isLastChild);
    });
  }
}

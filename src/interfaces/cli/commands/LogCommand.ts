/**
 * ARCHITECTURE: Interface layer - Log command (refactored)
 * Pattern: Query adapter with Result-based error handling
 * Rationale: Separates query logic from presentation with proper error propagation
 */

import { type Command, Option } from 'commander';
import { z } from 'zod';
import type { GetDecisionLogResult } from '../../../application/handlers/decision/GetDecisionLogHandler';
import type {
  ArgumentSummary,
  DebateHistoryResult,
} from '../../../application/handlers/GetDebateHistoryHandler';
import type { IQueryBus } from '../../../application/handlers/QueryBus';
import type { GetDecisionLogQuery } from '../../../application/queries/decision';
import type { GetDebateHistoryQuery } from '../../../application/queries/GetDebateHistoryQuery';
import type { ISimulationCatalog } from '../../../core/repositories/ISimulationCatalog';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import {
  DomainError,
  InternalError,
  NotFoundError,
  ValidationError,
} from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { ArgumentType } from '../../../simulations/debate';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';
import { escapeControl } from '../output/escape';

const argumentType = z.enum(ArgumentType);
const logOptions = z.tuple([
  z.strictObject({
    graph: z.boolean().default(false),
    agent: z.string().trim().length(36).optional(),
    type: argumentType.optional(),
    limit: z
      .string()
      .trim()
      .regex(/^\d+$/)
      .transform(Number)
      .pipe(z.int().min(1).max(1000))
      .optional(),
    json: z.boolean().default(false),
  }),
]);

type ValidatedLogOptions = GetDebateHistoryQuery & {
  readonly jsonOutput: boolean;
};

export class LogCommand extends BaseCommand {
  protected override readonly optionsSchema = logOptions;

  constructor(
    private readonly catalog: Pick<ISimulationCatalog, 'getActiveSummary'>,
    private readonly queryBus: IQueryBus,
    context: CommandContext
  ) {
    super('log', 'View simulation history', context);
  }

  protected setupOptions(command: Command): void {
    command
      .option('--graph', 'Show argument relationships as tree')
      .option('--agent <uuid>', 'Filter by specific agent')
      .addOption(
        new Option('--type <type>', 'Filter by argument type').choices(
          argumentType.options
        )
      )
      .option('--limit <number>', 'Limit number of entries')
      .option('--json', 'Output as JSON');
  }

  protected validateOptions([{ agent, graph, type, limit, json }]: z.infer<
    typeof logOptions
  >): Result<ValidatedLogOptions, ValidationError> {
    const parsedAgent =
      agent === undefined ? ok(undefined) : AgentIdGenerator.fromString(agent);
    return parsedAgent.map((agentId) => ({
      includeRelationships: graph,
      jsonOutput: json,
      ...(agentId === undefined ? {} : { agentFilter: agentId }),
      ...(type === undefined ? {} : { typeFilter: type }),
      ...(limit === undefined ? {} : { limit }),
    }));
  }

  protected async execute(
    options: ValidatedLogOptions
  ): Promise<Result<void, DomainError>> {
    const active = await this.catalog.getActiveSummary();
    if (active.isErr()) {
      return active.error instanceof NotFoundError
        ? this.showDebate(options)
        : err(active.error);
    }
    const { id, type } = active.value;
    if (type === 'debate')
      return this.showDebate({ ...options, simulationId: id });
    if (type !== 'decision')
      return err(new InternalError(`No log view for simulation type: ${type}`));
    if (
      options.jsonOutput ||
      options.includeRelationships ||
      options.agentFilter ||
      options.typeFilter ||
      options.limit !== undefined
    ) {
      return err(new ValidationError('Log options apply only to debates'));
    }
    return this.showDecision(id);
  }

  private async showDecision(
    simulationId: SimulationId
  ): Promise<Result<void, DomainError>> {
    const result = await this.queryBus.execute<
      GetDecisionLogQuery,
      GetDecisionLogResult
    >({ simulationId }, 'GetDecisionLogQuery');
    if (result.isErr()) return err(this.toDomainError(result.error));

    console.log(`Decision: ${escapeControl(result.value.topic)}`);
    for (const { id, kind, text } of result.value.entries) {
      console.log(
        `[${escapeControl(id.slice(0, 7))}] ${escapeControl(kind)}: ${escapeControl(text)}`
      );
    }
    return ok(undefined);
  }

  private async showDebate(
    validatedOptions: ValidatedLogOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Retrieving debate history', {
      options: validatedOptions,
    });
    const { jsonOutput, ...query } = validatedOptions;
    const result = await this.queryBus.execute<
      GetDebateHistoryQuery,
      DebateHistoryResult
    >(query, 'GetDebateHistoryQuery');
    if (result.isErr()) return err(this.toDomainError(result.error));

    const history = result.value;

    // Display results
    if (jsonOutput) {
      console.log(JSON.stringify(history, null, 2));
    } else {
      this.displayHistory(history, validatedOptions);
    }

    this.context.logger.info('Debate history displayed', {
      argumentCount: history.argumentCount,
      participantCount: history.participantCount,
    });

    return ok(undefined);
  }

  private toDomainError(error: Error): DomainError {
    return error instanceof DomainError
      ? error
      : new InternalError(error.message, error);
  }

  private displayHistory(
    history: DebateHistoryResult,
    options: ValidatedLogOptions
  ): void {
    console.log(
      `Debate: ${escapeControl(history.topic)} [${escapeControl(history.status)}]`
    );
    console.log(
      `Participants: ${history.participantCount} | Arguments: ${history.argumentCount}`
    );
    console.log('');

    if (history.arguments.length === 0) {
      console.log('No arguments yet. Submit the first argument with:');
      console.log('  townhall argument --agent <agent-id> --type <type> ...');
      return;
    }

    if (options.includeRelationships && history.relationships) {
      this.displayGraphView(history);
    } else {
      this.displayListView(history);
    }
  }

  private displayListView(history: DebateHistoryResult): void {
    history.arguments.forEach((arg, index) => {
      const timestamp = new Date(arg.timestamp).toLocaleString();
      console.log(
        `${index + 1}. [${escapeControl(arg.shortHash)}] ${escapeControl(arg.agentName)} (${arg.type}) - ${timestamp}`
      );
      console.log(`   "${escapeControl(arg.preview)}"`);
      console.log('');
    });
  }

  private displayGraphView(history: DebateHistoryResult): void {
    // Simple tree representation
    const relationshipMap = new Map<string, string[]>();

    // Build relationship map
    history.relationships?.forEach((rel) => {
      const childIds = relationshipMap.get(rel.toId);
      if (childIds === undefined) {
        relationshipMap.set(rel.toId, [rel.fromId]);
      } else {
        childIds.push(rel.fromId);
      }
    });

    // Find root arguments. A filter or a limit can hide the target of a reply.
    // Then show the reply as a root.
    const shownIds = new Set(history.arguments.map((arg) => arg.id));
    const referencedIds = new Set<string>(
      history.relationships
        ?.filter((r) => shownIds.has(r.toId))
        .map((r) => r.fromId) || []
    );
    const rootArguments = history.arguments.filter(
      (arg) => !referencedIds.has(arg.id)
    );

    // Display each root and its children
    rootArguments.forEach((root) => {
      this.displayArgumentTree(root, history.arguments, relationshipMap, 0);
    });
  }

  private displayArgumentTree(
    argument: ArgumentSummary,
    allArguments: readonly ArgumentSummary[],
    relationshipMap: Map<string, string[]>,
    depth: number
  ): void {
    const indent = '  '.repeat(depth);
    const prefix = depth === 0 ? '' : '└── ';

    console.log(
      `${indent}${prefix}${escapeControl(argument.shortHash)} (${escapeControl(argument.agentName)}: ${argument.type})`
    );

    // Find and display children
    const childIds = relationshipMap.get(argument.id) || [];
    childIds.forEach((childId) => {
      const childArg = allArguments.find((a) => a.id === childId);
      if (childArg) {
        this.displayArgumentTree(
          childArg,
          allArguments,
          relationshipMap,
          depth + 1
        );
      }
    });
  }
}

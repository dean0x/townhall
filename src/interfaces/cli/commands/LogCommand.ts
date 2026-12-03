/**
 * ARCHITECTURE: Interface layer - Log command (refactored)
 * Pattern: Query adapter with Result-based error handling
 * Rationale: Separates query logic from presentation with proper error propagation
 */

import { type Command, Option } from 'commander';
import type {
  ArgumentSummary,
  DebateHistoryResult,
} from '../../../application/handlers/GetDebateHistoryHandler';
import type { IQueryBus } from '../../../application/handlers/QueryBus';
import type { GetDebateHistoryQuery } from '../../../application/queries/GetDebateHistoryQuery';
import {
  type AgentId,
  AgentIdGenerator,
} from '../../../core/value-objects/AgentId';
import { type DomainError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { ArgumentType } from '../../../simulations/debate';
import { BaseCommand, type CommandContext } from '../base/BaseCommand';

interface LogOptions {
  graph?: boolean;
  agent?: string;
  type?: ArgumentType;
  limit?: string;
  json?: boolean;
}

interface ValidatedLogOptions {
  agentFilter?: AgentId;
  typeFilter?: ArgumentType;
  limit?: number;
  includeRelationships: boolean;
  jsonOutput: boolean;
}

export class LogCommand extends BaseCommand {
  constructor(
    private readonly queryBus: IQueryBus,
    context: CommandContext
  ) {
    super(
      'log',
      'View debate history with various formatting options',
      context
    );
  }

  protected setupOptions(command: Command): void {
    command
      .option('--graph', 'Show argument relationships as tree')
      .option('--agent <uuid>', 'Filter by specific agent')
      .addOption(
        new Option('--type <type>', 'Filter by argument type').choices([
          'deductive',
          'inductive',
          'empirical',
        ])
      )
      .option('--limit <number>', 'Limit number of entries')
      .option('--json', 'Output as JSON');
  }

  protected validateOptions(
    options: LogOptions
  ): Result<ValidatedLogOptions, ValidationError> {
    // Validate agent ID if provided
    let agentFilter: AgentId | undefined;
    if (options.agent) {
      const agentIdResult = this.validateAgentId(options.agent);
      if (agentIdResult.isErr()) {
        return err(agentIdResult.error);
      }
      agentFilter = agentIdResult.value;
    }

    // Validate limit if provided
    let limit: number | undefined;
    if (options.limit) {
      const limitResult = this.validateLimit(options.limit);
      if (limitResult.isErr()) {
        return err(limitResult.error);
      }
      limit = limitResult.value;
    }

    const validated: ValidatedLogOptions = {
      includeRelationships: options.graph || false,
      jsonOutput: options.json || false,
    };
    if (agentFilter) validated.agentFilter = agentFilter;
    if (options.type) validated.typeFilter = options.type;
    if (limit !== undefined) validated.limit = limit;

    return ok(validated);
  }

  protected async execute(
    validatedOptions: ValidatedLogOptions
  ): Promise<Result<void, DomainError>> {
    this.context.logger.info('Retrieving debate history', {
      options: validatedOptions,
    });

    // Build query
    const query: GetDebateHistoryQuery = {
      includeRelationships: validatedOptions.includeRelationships,
    };
    if (validatedOptions.agentFilter)
      (query as Record<string, unknown>).agentFilter =
        validatedOptions.agentFilter;
    if (validatedOptions.typeFilter)
      (query as Record<string, unknown>).typeFilter =
        validatedOptions.typeFilter;
    if (validatedOptions.limit !== undefined)
      (query as Record<string, unknown>).limit = validatedOptions.limit;

    const result = await this.queryBus.execute<
      GetDebateHistoryQuery,
      DebateHistoryResult
    >(query, 'GetDebateHistoryQuery');

    if (result.isErr()) {
      return err(result.error as DomainError);
    }

    const history = result.value;

    // Display results
    if (validatedOptions.jsonOutput) {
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

  private validateAgentId(agentId: string): Result<AgentId, ValidationError> {
    return AgentIdGenerator.fromString(agentId);
  }

  private validateLimit(limitStr: string): Result<number, ValidationError> {
    const limit = parseInt(limitStr, 10);
    if (Number.isNaN(limit) || limit < 1 || limit > 1000) {
      return err(
        new ValidationError(
          'Limit must be a number between 1 and 1000',
          'limit'
        )
      );
    }
    return ok(limit);
  }

  private displayHistory(
    history: DebateHistoryResult,
    options: ValidatedLogOptions
  ): void {
    console.log(`Debate: ${history.topic} [${history.status}]`);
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
        `${index + 1}. [${arg.shortHash}] ${arg.agentName} (${arg.type}) - ${timestamp}`
      );
      console.log(`   "${arg.preview}"`);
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

    // Find root arguments (those not referenced by others)
    const referencedIds = new Set<string>(
      history.relationships?.map((r) => r.fromId) || []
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
      `${indent}${prefix}${argument.shortHash} (${argument.agentName}: ${argument.type})`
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

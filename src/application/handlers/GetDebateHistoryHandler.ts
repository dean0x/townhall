/**
 * ARCHITECTURE: Application layer query handler
 * Pattern: Read-only handler with multiple data sources
 * Rationale: Provides complex read operations with relationship data
 */

import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../core/repositories/IAgentRepository';
import { NotFoundError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { Tokens } from '../../shared/tokens';
import type {
  ArgumentRelationship,
  DebateSimulation,
  RelationshipBuilder,
} from '../../simulations/debate';
import { type Argument, Concession, Rebuttal } from '../../simulations/debate';
import type {
  IArgumentRepository,
  IDebateRepository,
} from '../../simulations/debate/repositories';
import { DebateTokens } from '../../simulations/debate/tokens';
import type { GetDebateHistoryQuery } from '../queries/GetDebateHistoryQuery';
import type { IQueryHandler } from './QueryBus';

export interface ArgumentSummary {
  readonly id: string;
  readonly shortHash: string;
  readonly agentName: string;
  readonly type: string;
  readonly preview: string;
  readonly timestamp: string;
  readonly sequenceNumber: number;
}

export interface DebateHistoryResult {
  readonly simulationId: string;
  readonly topic: string;
  readonly status: string;
  readonly arguments: ArgumentSummary[];
  readonly relationships?: ArgumentRelationship[];
  readonly participantCount: number;
  readonly argumentCount: number;
}

@injectable()
export class GetDebateHistoryHandler
  implements IQueryHandler<GetDebateHistoryQuery, DebateHistoryResult>
{
  constructor(
    @inject(DebateTokens.SimulationRepository.symbol)
    private readonly simulationRepo: IDebateRepository,
    @inject(DebateTokens.ArgumentRepository.symbol)
    private readonly argumentRepo: IArgumentRepository,
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: IAgentRepository,
    @inject(DebateTokens.RelationshipBuilder.symbol)
    _relationshipBuilder: RelationshipBuilder
  ) {}

  public async handle(
    query: GetDebateHistoryQuery
  ): Promise<Result<DebateHistoryResult, Error>> {
    // Get simulation (active if not specified)
    let simulation: DebateSimulation;
    if (query.simulationId) {
      const simResult = await this.simulationRepo.findById(query.simulationId);
      if (simResult.isErr()) {
        return err(simResult.error);
      }
      simulation = simResult.value;
    } else {
      const activeResult = await this.simulationRepo.getActive();
      if (activeResult.isErr()) {
        if (!(activeResult.error instanceof NotFoundError)) {
          return err(activeResult.error);
        }
        // No active debate - return empty result
        return ok({
          simulationId: '',
          topic: 'No active debate',
          status: 'inactive',
          arguments: [],
          participantCount: 0,
          argumentCount: 0,
        });
      }
      simulation = activeResult.value;
    }

    // Get arguments for simulation
    const argumentsResult = await this.argumentRepo.findBySimulation(
      simulation.id
    );
    if (argumentsResult.isErr()) {
      return err(argumentsResult.error);
    }

    let argumentList = argumentsResult.value;

    // Apply filters
    if (query.agentFilter) {
      argumentList = argumentList.filter(
        (arg) => arg.agentId === query.agentFilter
      );
    }

    if (query.typeFilter) {
      argumentList = argumentList.filter(
        (arg) => arg.type === query.typeFilter
      );
    }

    // Sort by sequence number (chronological order)
    argumentList.sort(
      (a, b) => a.metadata.sequenceNumber - b.metadata.sequenceNumber
    );

    // Apply limit
    if (query.limit && query.limit > 0) {
      argumentList = argumentList.slice(0, query.limit);
    }

    // Build argument summaries
    const argumentSummaries = await this.buildArgumentSummaries(argumentList);

    // Build relationships if requested
    let relationships: ArgumentRelationship[] | undefined;
    if (query.includeRelationships) {
      relationships = this.buildRelationships(argumentList);
    }

    const result: DebateHistoryResult = {
      simulationId: simulation.id,
      topic: simulation.topic,
      status: simulation.status,
      arguments: argumentSummaries,
      ...(relationships !== undefined && { relationships }),
      participantCount: simulation.getParticipantCount(),
      argumentCount: simulation.getArgumentCount(),
    };

    return ok(result);
  }

  private async buildArgumentSummaries(
    argumentList: Argument[]
  ): Promise<ArgumentSummary[]> {
    const agentIds = [...new Set(argumentList.map((arg) => arg.agentId))];
    const agentResults = await Promise.all(
      agentIds.map((id) => this.agentRepo.findById(id))
    );

    const agentMap = new Map<string, string>();
    agentResults.forEach((result, index) => {
      const agentId = agentIds[index];
      if (agentId !== undefined) {
        agentMap.set(
          agentId,
          result.isOk() ? result.value.name : 'Unknown Agent'
        );
      }
    });

    return argumentList.map((argument) => {
      const agentName = agentMap.get(argument.agentId) || 'Unknown Agent';
      const preview =
        argument.content.text.length > 100
          ? `${argument.content.text.substring(0, 100)}...`
          : argument.content.text;

      return {
        id: argument.id,
        shortHash: argument.metadata.shortHash,
        agentName,
        type: argument.type,
        preview,
        timestamp: argument.timestamp,
        sequenceNumber: argument.metadata.sequenceNumber,
      };
    });
  }

  private buildRelationships(argumentList: Argument[]): ArgumentRelationship[] {
    const relationships: ArgumentRelationship[] = [];

    for (const argument of argumentList) {
      if (argument instanceof Rebuttal) {
        relationships.push({
          fromId: argument.id,
          toId: argument.targetArgumentId,
          type: 'rebuts',
        });
      } else if (argument instanceof Concession) {
        relationships.push({
          fromId: argument.id,
          toId: argument.targetArgumentId,
          type: 'concedes_to',
        });
      }
    }

    return relationships;
  }
}

/**
 * ARCHITECTURE: Application layer query handler for argument chains
 * Pattern: Query handler with recursive traversal
 * Rationale: Builds complete argument chains for analysis
 */

import { inject, injectable } from 'tsyringe';
import { NotFoundError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import type { Argument } from '../../simulations/debate';
import type { IArgumentRepository } from '../../simulations/debate/repositories';
import { DebateTokens } from '../../simulations/debate/tokens';
import type { GetArgumentChainQuery } from '../queries/GetArgumentChainQuery';
import type { IQueryHandler } from './QueryBus';

export interface ArgumentNode {
  readonly argument: Argument;
  readonly children: ArgumentNode[];
  readonly metadata?: {
    readonly depth: number;
    readonly type: string;
    readonly agentId: string;
  };
}

export interface GetArgumentChainResult {
  readonly root: ArgumentNode;
  readonly totalArguments: number;
  readonly maxDepthReached: number;
}

@injectable()
export class GetArgumentChainHandler
  implements IQueryHandler<GetArgumentChainQuery, GetArgumentChainResult>
{
  constructor(
    @inject(DebateTokens.ArgumentRepository.symbol)
    private readonly argumentRepo: IArgumentRepository
  ) {}

  public async handle(
    query: GetArgumentChainQuery
  ): Promise<Result<GetArgumentChainResult, NotFoundError>> {
    // Retrieve root argument
    const rootResult = await this.argumentRepo.findById(query.rootArgumentId);
    if (rootResult.isErr()) {
      return err(new NotFoundError('Root argument', query.rootArgumentId));
    }

    const root = rootResult.value;
    const maxDepth = Math.min(query.maxDepth || 10, 100);

    // Build argument chain recursively
    const chainResult = await this.buildChain(
      root,
      0,
      maxDepth,
      query.includeMetadata || false
    );
    if (chainResult.isErr()) {
      return err(chainResult.error);
    }

    const rootNode = chainResult.value;

    // Calculate statistics
    const stats = this.calculateStats(rootNode);

    return ok({
      root: rootNode,
      totalArguments: stats.total,
      maxDepthReached: stats.maxDepth,
    });
  }

  private async buildChain(
    argument: Argument,
    currentDepth: number,
    maxDepth: number,
    includeMetadata: boolean
  ): Promise<Result<ArgumentNode, NotFoundError>> {
    const node: ArgumentNode = {
      argument,
      children: [],
      ...(includeMetadata
        ? {
            metadata: {
              depth: currentDepth,
              type: argument.type,
              agentId: argument.agentId,
            },
          }
        : {}),
    };

    // Stop if max depth reached
    if (currentDepth >= maxDepth) {
      return ok(node);
    }

    // Find related arguments
    const relationshipsResult = await this.argumentRepo.findRelationships(
      argument.id
    );
    if (relationshipsResult.isErr()) {
      return ok(node); // Return node without children if relationships can't be found
    }

    const relationships = relationshipsResult.value;
    const childIds = [
      ...(relationships.rebuttals || []),
      ...(relationships.concessions || []),
      ...(relationships.supports || []),
    ];

    if (childIds.length === 0) {
      return ok(node);
    }

    // PERFORMANCE: Batch load all children in a single operation (O(1) vs O(N))
    const childArgsResult = await this.argumentRepo.findByIds(childIds);
    if (childArgsResult.isErr()) {
      return ok(node); // Return node without children if batch load fails
    }

    const childArgs = childArgsResult.value;

    // Build child nodes in parallel
    const childNodes = await Promise.all(
      childIds.flatMap((id) => {
        const child = childArgs.get(id);
        if (child === undefined) {
          return [];
        }
        return [
          this.buildChain(child, currentDepth + 1, maxDepth, includeMetadata),
        ];
      })
    );

    node.children.push(
      ...childNodes.filter((r) => r.isOk()).map((r) => r.value)
    );

    return ok(node);
  }

  private calculateStats(node: ArgumentNode): {
    total: number;
    maxDepth: number;
  } {
    let total = 1;
    let maxDepth = 0;

    const traverse = (n: ArgumentNode, depth: number): void => {
      maxDepth = Math.max(maxDepth, depth);
      for (const child of n.children) {
        total++;
        traverse(child, depth + 1);
      }
    };

    traverse(node, 0);
    return { total, maxDepth };
  }
}

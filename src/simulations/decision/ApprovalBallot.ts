import {
  type AgentId,
  AgentIdGenerator,
} from '../../core/value-objects/AgentId';
import {
  type Timestamp,
  TimestampGenerator,
} from '../../core/value-objects/Timestamp';
import type { BaseBallot } from '../../core/voting/BaseBallot';
import { ValidationError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { MAX_DECISION_PROPOSALS } from './DecisionSimulationConfig';
import {
  type ProposalId,
  ProposalIdGenerator,
} from './value-objects/ProposalId';

export interface CreateApprovalBallotParams {
  readonly agentId: string;
  readonly proposalIds: readonly string[];
  readonly timestamp: string;
}

/** One agent's approval of one or more distinct proposals. */
export class ApprovalBallot implements BaseBallot {
  private constructor(
    public readonly agentId: AgentId,
    public readonly proposalIds: readonly ProposalId[],
    public readonly timestamp: Timestamp
  ) {
    Object.freeze(this);
  }

  /**
   * Check the ballot fields. The decision checks proposal and voter membership.
   * @example ApprovalBallot.create({ agentId, proposalIds: [proposal.id], timestamp })
   */
  public static create({
    agentId,
    proposalIds,
    timestamp,
  }: CreateApprovalBallotParams): Result<ApprovalBallot, ValidationError> {
    return AgentIdGenerator.fromString(agentId)
      .mapErr((error) => new ValidationError(error.message, 'agentId'))
      .andThen((voter) =>
        TimestampGenerator.fromString(timestamp).andThen((time) =>
          parseProposalIds(proposalIds).map(
            (ids) => new ApprovalBallot(voter, ids, time)
          )
        )
      );
  }
}

function parseProposalIds(
  proposalIds: readonly string[]
): Result<readonly ProposalId[], ValidationError> {
  if (!Array.isArray(proposalIds)) {
    return proposalIdsError('A ballot must list proposal IDs in an array');
  }
  const count = proposalIds.length;
  if (count === 0 || count > MAX_DECISION_PROPOSALS) {
    return proposalIdsError(
      `A ballot must list 1 to ${MAX_DECISION_PROPOSALS} proposals`
    );
  }
  const unique = new Set<ProposalId>();
  for (let index = 0; index < count; index++) {
    const value = proposalIds[index];
    if (typeof value !== 'string') {
      return proposalIdsError('A ballot must list valid proposal IDs');
    }
    const parsed = ProposalIdGenerator.fromHash(value);
    if (parsed.isErr()) return proposalIdsError(parsed.error.message);
    if (unique.has(parsed.value)) {
      return proposalIdsError('A ballot cannot repeat a proposal ID');
    }
    unique.add(parsed.value);
  }
  return ok(Object.freeze([...unique]));
}

function proposalIdsError(message: string) {
  return err(new ValidationError(message, 'proposalIds'));
}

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
import { readDataField } from './dataFields';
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
  public static create(
    input: CreateApprovalBallotParams
  ): Result<ApprovalBallot, ValidationError> {
    try {
      const agentId = readDataField(input, 'agentId');
      if (typeof agentId !== 'string') {
        return err(new ValidationError('Agent ID must be text', 'agentId'));
      }
      const timestamp = readDataField(input, 'timestamp');
      if (typeof timestamp !== 'string') {
        return err(new ValidationError('Timestamp must be text', 'timestamp'));
      }
      const voter = AgentIdGenerator.fromString(agentId);
      if (voter.isErr()) {
        return err(new ValidationError(voter.error.message, 'agentId'));
      }
      const time = TimestampGenerator.fromString(timestamp);
      if (time.isErr()) return err(time.error);
      return parseProposalIds(readDataField(input, 'proposalIds')).map(
        (ids) => new ApprovalBallot(voter.value, ids, time.value)
      );
    } catch {
      return err(new ValidationError('Could not read ballot fields', 'ballot'));
    }
  }
}

function parseProposalIds(
  proposalIds: unknown
): Result<readonly ProposalId[], ValidationError> {
  if (!Array.isArray(proposalIds)) {
    return proposalIdsError('A ballot must list proposal IDs in an array');
  }
  const count = readDataField(proposalIds, 'length');
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_DECISION_PROPOSALS
  ) {
    return proposalIdsError(
      `A ballot must list 1 to ${MAX_DECISION_PROPOSALS} proposals`
    );
  }
  const unique = new Set<ProposalId>();
  for (let index = 0; index < count; index++) {
    const parsed = ProposalIdGenerator.fromHash(
      readDataField(proposalIds, index)
    );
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

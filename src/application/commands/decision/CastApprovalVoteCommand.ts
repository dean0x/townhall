import {
  type AgentId,
  AgentIdGenerator,
} from '../../../core/value-objects/AgentId';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { MAX_DECISION_PROPOSALS } from '../../../simulations/decision/DecisionSimulationConfig';
import { readDataField } from '../../../simulations/decision/dataFields';

export interface CastApprovalVoteCommand {
  readonly agentId: AgentId;
  readonly proposalRefs: readonly string[];
}

/** Copy the ballot input before the first repository call. */
export function parseCastApprovalVoteCommand(
  command: unknown
): Result<CastApprovalVoteCommand, ValidationError> {
  if (command === null || typeof command !== 'object') {
    return err(
      new ValidationError('Ballot command must be an object', 'command')
    );
  }
  try {
    const voter = readDataField(command, 'agentId');
    if (typeof voter !== 'string') {
      return err(new ValidationError('Agent ID must be text', 'agentId'));
    }
    const agent = AgentIdGenerator.fromString(voter);
    if (agent.isErr()) return err(agent.error);
    return parseRefs(readDataField(command, 'proposalRefs')).map(
      (proposalRefs) => ({ agentId: agent.value, proposalRefs })
    );
  } catch {
    return err(new ValidationError('Could not read ballot fields', 'command'));
  }
}

function parseRefs(refs: unknown): Result<readonly string[], ValidationError> {
  const invalid = (message: string) =>
    err(new ValidationError(message, 'proposalRefs'));
  if (!Array.isArray(refs))
    return invalid('Proposal references must be an array');
  const count = readDataField(refs, 'length');
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 1 ||
    count > MAX_DECISION_PROPOSALS
  ) {
    return invalid(
      `A ballot must list 1 to ${MAX_DECISION_PROPOSALS} proposal references`
    );
  }
  const list: string[] = [];
  for (let index = 0; index < count; index++) {
    const ref = readDataField(refs, index);
    if (typeof ref !== 'string')
      return invalid('Proposal reference must be text');
    list.push(ref);
  }
  return ok(Object.freeze(list));
}

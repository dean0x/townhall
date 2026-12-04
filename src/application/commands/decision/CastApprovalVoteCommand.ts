import type { AgentId } from '../../../core/value-objects/AgentId';

export interface CastApprovalVoteCommand {
  readonly agentId: AgentId;
  readonly proposalRefs: readonly string[];
}

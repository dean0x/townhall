import type { AgentId } from '../../../core/value-objects/AgentId';

export interface FinalizeDecisionCommand {
  readonly agentId: AgentId;
}

import type { AgentId } from '../../../core/value-objects/AgentId';

export interface ResolveObjectionCommand {
  readonly agentId: AgentId;
  readonly objectionRef: string;
  readonly note: string;
}

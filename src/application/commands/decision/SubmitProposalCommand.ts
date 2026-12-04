import type { AgentId } from '../../../core/value-objects/AgentId';

export interface SubmitProposalCommand {
  readonly agentId: AgentId;
  readonly title: string;
  readonly textContent: string;
  readonly category?: string;
}

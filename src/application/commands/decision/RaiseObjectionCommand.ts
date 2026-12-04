import type { AgentId } from '../../../core/value-objects/AgentId';
import type { ObjectionSeverity } from '../../../simulations/decision';

export interface RaiseObjectionCommand {
  readonly agentId: AgentId;
  readonly proposalRef: string;
  readonly severity: ObjectionSeverity;
  readonly textContent: string;
}

import type { AgentId } from '../../../core/value-objects/AgentId';
import type { EvaluationSentiment } from '../../../simulations/decision';

export interface SubmitEvaluationCommand {
  readonly agentId: AgentId;
  readonly proposalRef: string;
  readonly sentiment: EvaluationSentiment;
  readonly textContent: string;
}

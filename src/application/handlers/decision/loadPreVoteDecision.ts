import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { IDecisionRepository } from '../../../simulations/decision/repositories';
import { loadActiveDecision } from './loadActiveDecision';

export async function loadPreVoteDecision(
  agentId: AgentId,
  agentRepo: Pick<IAgentRepository, 'findById'>,
  decisionRepo: Pick<IDecisionRepository, 'getActive'>
) {
  const active = await loadActiveDecision(agentId, agentRepo, decisionRepo);
  return active.andThen((decision) =>
    decision.checkPreVote().map(() => decision)
  );
}

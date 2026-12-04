import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { AgentId } from '../../../core/value-objects/AgentId';
import { err } from '../../../shared/result';
import type { IDecisionRepository } from '../../../simulations/decision/repositories';

export async function loadActiveDecision(
  agentId: AgentId,
  agentRepo: Pick<IAgentRepository, 'findById'>,
  decisionRepo: Pick<IDecisionRepository, 'getActive'>
) {
  const agent = await agentRepo.findById(agentId);
  if (agent.isErr()) return err(agent.error);
  return decisionRepo.getActive();
}

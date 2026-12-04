import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { err } from '../../../shared/result';
import type { IDecisionRepository } from '../../../simulations/decision/repositories';

function loadActiveDecision(
  decisionRepo: Pick<IDecisionRepository, 'getActive'>
) {
  return decisionRepo.getActive();
}

export function loadDecision(
  decisionRepo: Pick<IDecisionRepository, 'getActive' | 'findById'>,
  simulationId?: SimulationId
) {
  return simulationId === undefined
    ? loadActiveDecision(decisionRepo)
    : decisionRepo.findById(simulationId);
}

export async function loadActiveDecisionForAgent(
  agentId: AgentId,
  agentRepo: Pick<IAgentRepository, 'findById'>,
  decisionRepo: Pick<IDecisionRepository, 'getActive'>
) {
  const agent = await agentRepo.findById(agentId);
  if (agent.isErr()) return err(agent.error);
  return loadActiveDecision(decisionRepo);
}

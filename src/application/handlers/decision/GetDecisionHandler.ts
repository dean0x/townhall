import { inject, injectable } from 'tsyringe';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import type { Result } from '../../../shared/result';
import {
  type DecisionPhase,
  type DecisionStatus,
  DecisionTokens,
  type IDecisionRepository,
  type ProposalId,
  phaseOf,
} from '../../../simulations/decision';
import type { GetDecisionQuery } from '../../queries/decision';
import type { IQueryHandler } from '../QueryBus';
import { loadDecision } from './loadActiveDecision';

export interface GetDecisionResult {
  readonly simulationId: SimulationId;
  readonly topic: string;
  readonly createdAt: Timestamp;
  readonly status: DecisionStatus;
  readonly phase: DecisionPhase | null;
  readonly participantCount: number;
  readonly proposalCount: number;
  readonly evaluationCount: number;
  readonly openBlockingObjectionCount: number;
  readonly ballotCount: number;
  readonly winningProposalId: ProposalId | null;
}

@injectable()
export class GetDecisionHandler
  implements IQueryHandler<GetDecisionQuery, GetDecisionResult>
{
  constructor(
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: Pick<
      IDecisionRepository,
      'getActive' | 'findById'
    >
  ) {}

  public async handle(
    query: GetDecisionQuery
  ): Promise<Result<GetDecisionResult, Error>> {
    const decision = await loadDecision(this.decisionRepo, query.simulationId);
    return decision.map((sim) => ({
      simulationId: sim.id,
      topic: sim.topic,
      createdAt: sim.createdAt,
      status: sim.status,
      phase: phaseOf(sim),
      participantCount: sim.participantIds.length,
      proposalCount: sim.proposalIds.length,
      evaluationCount: sim.evaluationIds.length,
      openBlockingObjectionCount: sim.countOpenBlockingObjections(),
      ballotCount: sim.ballots.length,
      winningProposalId: sim.winningProposalId,
    }));
  }
}

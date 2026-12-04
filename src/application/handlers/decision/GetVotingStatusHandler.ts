import { inject, injectable } from 'tsyringe';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Result } from '../../../shared/result';
import {
  type DecisionStatus,
  DecisionTokens,
  type IDecisionRepository,
  type ProposalId,
} from '../../../simulations/decision';
import type { GetVotingStatusQuery } from '../../queries/decision';
import type { IQueryHandler } from '../QueryBus';
import { loadDecision } from './loadActiveDecision';

export interface GetVotingStatusResult {
  readonly simulationId: SimulationId;
  readonly status: DecisionStatus;
  readonly totalVotes: number;
  readonly participantCount: number;
  readonly participationRate: number;
  readonly winningProposalId: ProposalId | null;
}

@injectable()
export class GetVotingStatusHandler
  implements IQueryHandler<GetVotingStatusQuery, GetVotingStatusResult>
{
  constructor(
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: Pick<
      IDecisionRepository,
      'getActive' | 'findById'
    >
  ) {}

  public async handle(
    query: GetVotingStatusQuery
  ): Promise<Result<GetVotingStatusResult, Error>> {
    const decision = await loadDecision(this.decisionRepo, query.simulationId);
    return decision.map((sim) => {
      const totalVotes = sim.ballots.length;
      const participantCount = sim.participantIds.length;
      return {
        simulationId: sim.id,
        status: sim.status,
        totalVotes,
        participantCount,
        participationRate:
          participantCount === 0 ? 0 : totalVotes / participantCount,
        winningProposalId: sim.winningProposalId,
      };
    });
  }
}

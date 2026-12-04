import { inject, injectable } from 'tsyringe';
import { err, type Result } from '../../../shared/result';
import {
  DecisionTokens,
  type IDecisionRecordRepository,
  type IDecisionRepository,
  type Proposal,
  type ProposalId,
} from '../../../simulations/decision';
import type { ListProposalsQuery } from '../../queries/decision';
import type { IQueryHandler } from '../QueryBus';
import { loadDecision } from './loadActiveDecision';
import { loadListedDecisionRecords } from './loadListedDecisionRecords';

@injectable()
export class ListProposalsHandler
  implements IQueryHandler<ListProposalsQuery, readonly Proposal[]>
{
  constructor(
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: Pick<
      IDecisionRepository,
      'getActive' | 'findById'
    >,
    @inject(DecisionTokens.DecisionProposalRepository.symbol)
    private readonly proposalRepo: Pick<
      IDecisionRecordRepository<Proposal, ProposalId>,
      'findByIds'
    >
  ) {}

  public async handle(
    query: ListProposalsQuery
  ): Promise<Result<readonly Proposal[], Error>> {
    const decision = await loadDecision(this.decisionRepo, query.simulationId);
    if (decision.isErr()) return err(decision.error);
    return loadListedDecisionRecords(
      this.proposalRepo,
      decision.value.id,
      decision.value.proposalIds
    );
  }
}

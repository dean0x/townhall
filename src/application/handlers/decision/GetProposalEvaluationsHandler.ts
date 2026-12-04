import { inject, injectable } from 'tsyringe';
import { err, type Result } from '../../../shared/result';
import {
  DecisionTokens,
  type Evaluation,
  type EvaluationId,
  type IDecisionRecordRepository,
  type IDecisionRepository,
} from '../../../simulations/decision';
import type { GetProposalEvaluationsQuery } from '../../queries/decision';
import type { IQueryHandler } from '../QueryBus';
import { loadDecision } from './loadActiveDecision';
import { loadListedDecisionRecords } from './loadListedDecisionRecords';

@injectable()
export class GetProposalEvaluationsHandler
  implements IQueryHandler<GetProposalEvaluationsQuery, readonly Evaluation[]>
{
  constructor(
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: Pick<
      IDecisionRepository,
      'getActive' | 'findById'
    >,
    @inject(DecisionTokens.DecisionEvaluationRepository.symbol)
    private readonly evaluationRepo: Pick<
      IDecisionRecordRepository<Evaluation, EvaluationId>,
      'findByIds'
    >
  ) {}

  public async handle(
    query: GetProposalEvaluationsQuery
  ): Promise<Result<readonly Evaluation[], Error>> {
    const decision = await loadDecision(this.decisionRepo, query.simulationId);
    if (decision.isErr()) return err(decision.error);
    const { value: sim } = decision;
    const { proposalRef } = query;
    if (proposalRef === undefined) {
      return loadListedDecisionRecords(this.evaluationRepo, sim.evaluationIds);
    }

    const proposalId = sim.resolveProposalRef(proposalRef);
    if (proposalId.isErr()) return err(proposalId.error);
    const evaluations = await loadListedDecisionRecords(
      this.evaluationRepo,
      sim.evaluationIds
    );
    return evaluations.map((records) =>
      records.filter((record) => record.targetProposalId === proposalId.value)
    );
  }
}

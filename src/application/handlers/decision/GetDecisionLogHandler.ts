import { inject, injectable } from 'tsyringe';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import { err, ok, type Result } from '../../../shared/result';
import {
  DecisionTokens,
  type Evaluation,
  type EvaluationId,
  type IDecisionRecordRepository,
  type IDecisionRepository,
  type Objection,
  type ObjectionId,
  type Proposal,
  type ProposalId,
} from '../../../simulations/decision';
import type { GetDecisionLogQuery } from '../../queries/decision';
import type { IQueryHandler } from '../QueryBus';
import { loadDecision } from './loadActiveDecision';
import { loadListedDecisionRecords } from './loadListedDecisionRecords';

interface DecisionLogEntry {
  readonly id: ProposalId | EvaluationId | ObjectionId;
  readonly kind: 'proposal' | 'evaluation' | 'objection';
  readonly text: string;
  readonly timestamp: Timestamp;
}

export interface GetDecisionLogResult {
  readonly topic: string;
  readonly entries: readonly DecisionLogEntry[];
}

@injectable()
export class GetDecisionLogHandler
  implements IQueryHandler<GetDecisionLogQuery, GetDecisionLogResult>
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
    >,
    @inject(DecisionTokens.DecisionEvaluationRepository.symbol)
    private readonly evaluationRepo: Pick<
      IDecisionRecordRepository<Evaluation, EvaluationId>,
      'findByIds'
    >,
    @inject(DecisionTokens.DecisionObjectionRepository.symbol)
    private readonly objectionRepo: Pick<
      IDecisionRecordRepository<Objection, ObjectionId>,
      'findByIds'
    >
  ) {}

  public async handle(
    query: GetDecisionLogQuery
  ): Promise<Result<GetDecisionLogResult, Error>> {
    const decision = await loadDecision(this.decisionRepo, query.simulationId);
    if (decision.isErr()) return err(decision.error);
    const sim = decision.value;
    const [proposals, evaluations, objections] = await Promise.all([
      loadListedDecisionRecords(this.proposalRepo, sim.id, sim.proposalIds),
      loadListedDecisionRecords(this.evaluationRepo, sim.id, sim.evaluationIds),
      loadListedDecisionRecords(
        this.objectionRepo,
        sim.id,
        sim.objections.map(({ objectionId }) => objectionId)
      ),
    ]);
    if (proposals.isErr()) return err(proposals.error);
    if (evaluations.isErr()) return err(evaluations.error);
    if (objections.isErr()) return err(objections.error);

    const records = [
      ...proposals.value,
      ...evaluations.value,
      ...objections.value,
    ];
    records.sort((a, b) => Date.parse(a.timestamp) - Date.parse(b.timestamp));
    return ok({
      topic: sim.topic,
      entries: records.map((record) => ({
        id: record.id,
        kind: record.actionType,
        timestamp: record.timestamp,
        text:
          record.actionType === 'proposal' ? record.title : record.textContent,
      })),
    });
  }
}

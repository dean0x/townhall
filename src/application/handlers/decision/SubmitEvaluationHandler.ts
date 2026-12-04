import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  DecisionTokens,
  Evaluation,
  type EvaluationId,
  type IDecisionRecordRepository,
  type IDecisionRepository,
} from '../../../simulations/decision';
import type { SubmitEvaluationCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadPreVoteDecision } from './loadPreVoteDecision';

export interface SubmitEvaluationResult {
  readonly simulationId: SimulationId;
  readonly evaluationId: EvaluationId;
}

@injectable()
export class SubmitEvaluationHandler
  implements ICommandHandler<SubmitEvaluationCommand, SubmitEvaluationResult>
{
  constructor(
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: Pick<IAgentRepository, 'findById'>,
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: IDecisionRepository,
    @inject(DecisionTokens.DecisionEvaluationRepository.symbol)
    private readonly evaluationRepo: IDecisionRecordRepository<
      Evaluation,
      EvaluationId
    >,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: SubmitEvaluationCommand
  ): Promise<Result<SubmitEvaluationResult, Error>> {
    const { agentId, proposalRef, sentiment, textContent } = command;
    const active = await loadPreVoteDecision(
      agentId,
      this.agentRepo,
      this.decisionRepo
    );
    if (active.isErr()) return err(active.error);
    const decision = active.value;

    const created = decision
      .resolveProposalRef(proposalRef)
      .andThen((targetProposalId) =>
        TimestampGenerator.fromString(this.timestampService.now()).andThen(
          (timestamp) =>
            Evaluation.create(
              {
                simulationId: decision.id,
                agentId,
                timestamp,
                targetProposalId,
                sentiment,
                textContent,
              },
              this.cryptoService
            )
        )
      );
    if (created.isErr()) return err(created.error);
    const evaluation = created.value;

    const updated = decision.recordEvaluation(evaluation);
    if (updated.isErr()) return err(updated.error);
    const stored = await this.evaluationRepo.save(evaluation);
    if (stored.isErr()) return err(stored.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    await publishAfterSave(
      {
        eventId: `${evaluation.id}:DecisionEvaluationSubmitted`,
        eventType: 'DecisionEvaluationSubmitted',
        timestamp: evaluation.timestamp,
        aggregateId: decision.id,
        data: { evaluationId: evaluation.id, agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok({ simulationId: decision.id, evaluationId: evaluation.id });
  }
}

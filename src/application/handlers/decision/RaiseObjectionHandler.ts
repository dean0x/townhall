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
  type IDecisionRecordRepository,
  type IDecisionRepository,
  Objection,
  type ObjectionId,
} from '../../../simulations/decision';
import type { RaiseObjectionCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadPreVoteDecision } from './loadPreVoteDecision';

export interface RaiseObjectionResult {
  readonly simulationId: SimulationId;
  readonly objectionId: ObjectionId;
}

@injectable()
export class RaiseObjectionHandler
  implements ICommandHandler<RaiseObjectionCommand, RaiseObjectionResult>
{
  constructor(
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: Pick<IAgentRepository, 'findById'>,
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: IDecisionRepository,
    @inject(DecisionTokens.DecisionObjectionRepository.symbol)
    private readonly objectionRepo: IDecisionRecordRepository<
      Objection,
      ObjectionId
    >,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: RaiseObjectionCommand
  ): Promise<Result<RaiseObjectionResult, Error>> {
    const { agentId, proposalRef, severity, textContent } = command;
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
            Objection.create(
              {
                simulationId: decision.id,
                agentId,
                timestamp,
                targetProposalId,
                severity,
                textContent,
              },
              this.cryptoService
            )
        )
      );
    if (created.isErr()) return err(created.error);
    const objection = created.value;

    const updated = decision.recordObjection(objection);
    if (updated.isErr()) return err(updated.error);
    const stored = await this.objectionRepo.save(objection);
    if (stored.isErr()) return err(stored.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    await publishAfterSave(
      {
        eventId: `${objection.id}:DecisionObjectionRaised`,
        eventType: 'DecisionObjectionRaised',
        timestamp: objection.timestamp,
        aggregateId: decision.id,
        data: { objectionId: objection.id, agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok({ simulationId: decision.id, objectionId: objection.id });
  }
}

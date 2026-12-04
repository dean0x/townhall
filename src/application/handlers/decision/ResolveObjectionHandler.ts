import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  DecisionTokens,
  type IDecisionRepository,
  type ObjectionId,
} from '../../../simulations/decision';
import type { ResolveObjectionCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadPreVoteDecision } from './loadPreVoteDecision';

export interface ResolveObjectionResult {
  readonly simulationId: SimulationId;
  readonly objectionId: ObjectionId;
}

@injectable()
export class ResolveObjectionHandler
  implements ICommandHandler<ResolveObjectionCommand, ResolveObjectionResult>
{
  constructor(
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: Pick<IAgentRepository, 'findById'>,
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: IDecisionRepository,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: ResolveObjectionCommand
  ): Promise<Result<ResolveObjectionResult, Error>> {
    const { agentId, objectionRef, note } = command;
    const active = await loadPreVoteDecision(
      agentId,
      this.agentRepo,
      this.decisionRepo
    );
    if (active.isErr()) return err(active.error);
    const decision = active.value;

    const resolved = decision.resolveObjectionRef(objectionRef);
    if (resolved.isErr()) return err(resolved.error);
    const objectionId = resolved.value;
    const timestamp = TimestampGenerator.fromString(
      this.timestampService.now()
    );
    if (timestamp.isErr()) return err(timestamp.error);
    const updated = decision.resolveObjection(
      objectionId,
      agentId,
      note,
      timestamp.value
    );
    if (updated.isErr()) return err(updated.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    await publishAfterSave(
      {
        eventId: `${objectionId}:DecisionObjectionResolved`,
        eventType: 'DecisionObjectionResolved',
        timestamp: timestamp.value,
        aggregateId: decision.id,
        data: { objectionId, agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok({ simulationId: decision.id, objectionId });
  }
}

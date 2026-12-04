import { inject, injectable } from 'tsyringe';
import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import {
  type Timestamp,
  TimestampGenerator,
} from '../../../core/value-objects/Timestamp';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  DEFAULT_DECISION_CONFIG,
  DecisionSimulation,
} from '../../../simulations/decision';
import type { IDecisionRepository } from '../../../simulations/decision/repositories';
import { DecisionTokens } from '../../../simulations/decision/tokens';
import type { DecisionStatus } from '../../../simulations/decision/value-objects';
import {
  type CreateDecisionCommand,
  parseCreateDecisionCommand,
} from '../../commands/decision/CreateDecisionCommand';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';

export interface CreateDecisionResult {
  readonly simulationId: SimulationId;
  readonly topic: string;
  readonly status: DecisionStatus;
  readonly createdAt: Timestamp;
}

@injectable()
export class CreateDecisionHandler
  implements ICommandHandler<CreateDecisionCommand, CreateDecisionResult>
{
  constructor(
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: IDecisionRepository,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: CreateDecisionCommand
  ): Promise<Result<CreateDecisionResult, Error>> {
    const parsed = parseCreateDecisionCommand(command);
    if (parsed.isErr()) return err(parsed.error);

    const { topic, minProposalsBeforeVoting } = parsed.value;
    const created = TimestampGenerator.fromString(
      this.timestampService.now()
    ).andThen((createdAt) =>
      DecisionSimulation.create({
        topic,
        createdAt,
        cryptoService: this.cryptoService,
        config: {
          ...DEFAULT_DECISION_CONFIG,
          minProposalsBeforeVoting:
            minProposalsBeforeVoting ??
            DEFAULT_DECISION_CONFIG.minProposalsBeforeVoting,
        },
      })
    );
    if (created.isErr()) return err(created.error);

    const decision = created.value;
    const saved = await this.decisionRepo.create(decision);
    if (saved.isErr()) return err(saved.error);

    const active = await this.decisionRepo.switchActive(decision.id);
    if (active.isErr()) return err(active.error);

    await publishAfterSave(
      {
        eventId: `${decision.id}:DecisionCreated`,
        eventType: 'DecisionCreated',
        timestamp: decision.createdAt,
        aggregateId: decision.id,
        data: {},
      },
      this.eventBus,
      this.logger
    );

    return ok({
      simulationId: decision.id,
      topic: decision.topic,
      status: decision.status,
      createdAt: decision.createdAt,
    });
  }
}

import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { BusinessRuleError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  type DecisionSimulation,
  DecisionStatus,
  DecisionTokens,
  type IDecisionRepository,
  MAX_DECISION_PROPOSALS,
  type ProposalId,
} from '../../../simulations/decision';
import type { CastApprovalVoteCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadActiveDecisionForAgent } from './loadActiveDecision';

export interface CastApprovalVoteResult {
  readonly simulationId: SimulationId;
  readonly proposalIds: readonly ProposalId[];
}

@injectable()
export class CastApprovalVoteHandler
  implements ICommandHandler<CastApprovalVoteCommand, CastApprovalVoteResult>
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
    command: CastApprovalVoteCommand
  ): Promise<Result<CastApprovalVoteResult, Error>> {
    const { agentId, proposalRefs } = command;
    const active = await loadActiveDecisionForAgent(
      agentId,
      this.agentRepo,
      this.decisionRepo
    );
    if (active.isErr()) return err(active.error);
    const decision = active.value;
    if (
      decision.status !== DecisionStatus.EVALUATING &&
      decision.status !== DecisionStatus.VOTING
    ) {
      return err(
        new BusinessRuleError('Approval requires evaluation or voting')
      );
    }

    const resolved = resolveProposalRefs(decision, proposalRefs);
    if (resolved.isErr()) return err(resolved.error);
    const proposalIds = resolved.value;
    const voting =
      decision.status === DecisionStatus.EVALUATING
        ? decision.transitionToVoting()
        : ok(decision);
    if (voting.isErr()) return err(voting.error);

    const timestamp = TimestampGenerator.fromString(
      this.timestampService.now()
    );
    if (timestamp.isErr()) return err(timestamp.error);
    const updated = voting.value.recordBallot({
      agentId,
      proposalIds,
      timestamp: timestamp.value,
    });
    if (updated.isErr()) return err(updated.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    await publishAfterSave(
      {
        eventId: `${decision.id}:${agentId}:DecisionApprovalVoteCast`,
        eventType: 'DecisionApprovalVoteCast',
        timestamp: timestamp.value,
        aggregateId: decision.id,
        data: { agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok({ simulationId: decision.id, proposalIds });
  }
}

function resolveProposalRefs(
  decision: DecisionSimulation,
  refs: readonly string[]
): Result<readonly ProposalId[], Error> {
  if (!Array.isArray(refs)) {
    return err(
      new ValidationError(
        'A ballot must list proposal references in an array',
        'proposalRefs'
      )
    );
  }
  const count = refs.length;
  if (!Number.isInteger(count) || count < 1 || count > MAX_DECISION_PROPOSALS) {
    return err(
      new ValidationError(
        `A ballot must list 1 to ${MAX_DECISION_PROPOSALS} proposal references`,
        'proposalRefs'
      )
    );
  }
  const ids: ProposalId[] = [];
  for (let index = 0; index < count; index++) {
    const resolved = decision.resolveProposalRef(refs[index]);
    if (resolved.isErr()) return err(resolved.error);
    ids.push(resolved.value);
  }
  return ok(Object.freeze(ids));
}

import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { BusinessRuleError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  type DecisionSimulation,
  DecisionStatus,
  DecisionTokens,
  type IDecisionRecordRepository,
  type IDecisionRepository,
  type Proposal,
  type ProposalId,
} from '../../../simulations/decision';
import {
  type CastApprovalVoteCommand,
  parseCastApprovalVoteCommand,
} from '../../commands/decision/CastApprovalVoteCommand';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadActiveDecisionForAgent } from './loadActiveDecision';
import { loadListedDecisionRecords } from './loadListedDecisionRecords';

export interface CastApprovalVoteResult {
  readonly simulationId: SimulationId;
  readonly proposalIds: readonly ProposalId[];
  readonly proposalTitles: readonly string[];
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
    @inject(DecisionTokens.DecisionProposalRepository.symbol)
    private readonly proposalRepo: Pick<
      IDecisionRecordRepository<Proposal, ProposalId>,
      'findByIds'
    >,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: CastApprovalVoteCommand
  ): Promise<Result<CastApprovalVoteResult, Error>> {
    const parsed = parseCastApprovalVoteCommand(command);
    if (parsed.isErr()) return err(parsed.error);
    const { agentId, proposalRefs } = parsed.value;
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
    return this.saveVote(voting.value, agentId, proposalIds);
  }

  private async saveVote(
    decision: DecisionSimulation,
    agentId: AgentId,
    proposalIds: readonly ProposalId[]
  ): Promise<Result<CastApprovalVoteResult, Error>> {
    const timestamp = TimestampGenerator.fromString(
      this.timestampService.now()
    );
    if (timestamp.isErr()) return err(timestamp.error);
    const updated = decision.recordBallot({
      agentId,
      proposalIds,
      timestamp: timestamp.value,
    });
    if (updated.isErr()) return err(updated.error);
    const proposals = await loadListedDecisionRecords(
      this.proposalRepo,
      decision.id,
      proposalIds
    );
    if (proposals.isErr()) return err(proposals.error);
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
    return ok({
      simulationId: decision.id,
      proposalIds,
      proposalTitles: proposals.value.map(({ title }) => title),
    });
  }
}

function resolveProposalRefs(
  decision: DecisionSimulation,
  refs: readonly string[]
): Result<readonly ProposalId[], Error> {
  const ids: ProposalId[] = [];
  for (const ref of refs) {
    const resolved = decision.resolveProposalRef(ref);
    if (resolved.isErr()) return err(resolved.error);
    ids.push(resolved.value);
  }
  return ok(Object.freeze(ids));
}

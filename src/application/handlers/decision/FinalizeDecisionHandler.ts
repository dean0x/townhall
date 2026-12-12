import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { InternalError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  type DecisionSimulation,
  DecisionTokens,
  type DecisionVoteCalculator,
  type Evaluation,
  type EvaluationId,
  type IDecisionRecordRepository,
  type IDecisionRepository,
  type Proposal,
  type ProposalId,
  type VotingResults,
} from '../../../simulations/decision';
import type { FinalizeDecisionCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadActiveDecisionForAgent } from './loadActiveDecision';
import { loadListedDecisionRecords } from './loadListedDecisionRecords';

type WinnerSummary =
  | { readonly winningProposalId: null }
  | {
      readonly winningProposalId: ProposalId;
      readonly winnerTitle: string;
      readonly approvalCount: number;
      readonly participantCount: number;
    };

export type FinalizeDecisionResult = WinnerSummary & {
  readonly simulationId: SimulationId;
  readonly warning?: string;
};

@injectable()
export class FinalizeDecisionHandler
  implements ICommandHandler<FinalizeDecisionCommand, FinalizeDecisionResult>
{
  constructor(
    @inject(Tokens.AgentRepository.symbol)
    private readonly agentRepo: Pick<IAgentRepository, 'findById'>,
    @inject(DecisionTokens.DecisionRepository.symbol)
    private readonly decisionRepo: IDecisionRepository,
    @inject(DecisionTokens.DecisionProposalRepository.symbol)
    private readonly proposalRepo: IDecisionRecordRepository<
      Proposal,
      ProposalId
    >,
    @inject(DecisionTokens.DecisionEvaluationRepository.symbol)
    private readonly evaluationRepo: IDecisionRecordRepository<
      Evaluation,
      EvaluationId
    >,
    @inject(DecisionTokens.DecisionVoteCalculator.symbol)
    private readonly calculator: Pick<
      DecisionVoteCalculator,
      'calculateResults'
    >,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: FinalizeDecisionCommand
  ): Promise<Result<FinalizeDecisionResult, Error>> {
    const { agentId } = command;
    const active = await loadActiveDecisionForAgent(
      agentId,
      this.agentRepo,
      this.decisionRepo
    );
    if (active.isErr()) return err(active.error);
    const decision = active.value;
    const eligible = decision.checkCanDecide(agentId);
    if (eligible.isErr()) return err(eligible.error);

    const tallied = await this.tally(decision);
    if (tallied.isErr()) return err(tallied.error);
    const { winningProposalId } = tallied.value;
    const updated = decision.decide({ winningProposalId, decidedBy: agentId });
    if (updated.isErr()) return err(updated.error);
    const timestamp = TimestampGenerator.fromString(
      this.timestampService.now()
    );
    if (timestamp.isErr()) return err(timestamp.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    const result = { ...tallied.value, simulationId: decision.id };
    const warning = await this.clearActiveAfterSave(decision.id);
    await publishAfterSave(
      {
        eventId: `${decision.id}:DecisionFinalized`,
        eventType: 'DecisionFinalized',
        timestamp: timestamp.value,
        aggregateId: decision.id,
        data: { winningProposalId, agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok(warning === undefined ? result : { ...result, warning });
  }

  private async tally(
    decision: DecisionSimulation
  ): Promise<Result<WinnerSummary, Error>> {
    const {
      proposalIds,
      evaluationIds,
      ballots,
      participantIds,
      config: { votingRules: rules },
    } = decision;
    const proposals = await loadListedDecisionRecords(
      this.proposalRepo,
      decision.id,
      proposalIds
    );
    if (proposals.isErr()) return err(proposals.error);

    const evaluationCounts = new Map<ProposalId, number>();
    if (rules.tieBreaker === 'most_evaluations') {
      const evaluations = await loadListedDecisionRecords(
        this.evaluationRepo,
        decision.id,
        evaluationIds
      );
      if (evaluations.isErr()) return err(evaluations.error);
      for (const { targetProposalId } of evaluations.value) {
        evaluationCounts.set(
          targetProposalId,
          (evaluationCounts.get(targetProposalId) ?? 0) + 1
        );
      }
    }
    const results = this.calculator.calculateResults({
      proposals: proposals.value,
      ballots,
      participantIds,
      rules,
      evaluationCounts,
    });
    return this.summarize(results, proposals.value, participantIds.length);
  }

  private summarize(
    { winningProposalId, proposalResults }: VotingResults,
    proposals: readonly Proposal[],
    participantCount: number
  ): Result<WinnerSummary, InternalError> {
    if (winningProposalId === null) return ok({ winningProposalId });
    const winner = proposals.find(({ id }) => id === winningProposalId);
    const tally = proposalResults.find(
      ({ proposalId }) => proposalId === winningProposalId
    );
    if (winner === undefined || tally === undefined) {
      return err(
        new InternalError(
          'The vote tally has no details for the winning proposal'
        )
      );
    }
    return ok({
      winningProposalId,
      winnerTitle: winner.title,
      approvalCount: tally.approvalCount,
      participantCount,
    });
  }

  private async clearActiveAfterSave(
    simulationId: SimulationId
  ): Promise<string | undefined> {
    try {
      const cleared = await this.decisionRepo.clearActive(simulationId);
      if (cleared.isOk()) return undefined;
    } catch {
      // A rejected cleanup also leaves the saved decision in place.
    }
    const warning =
      'Decision saved, but the active reference could not be cleared';
    try {
      this.logger.warn(warning, { simulationId });
    } catch {
      // The caller still gets the warning if the logger fails.
    }
    return warning;
  }
}

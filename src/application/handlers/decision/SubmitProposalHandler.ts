import { inject, injectable } from 'tsyringe';
import type { IAgentRepository } from '../../../core/repositories/IAgentRepository';
import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { ITimestampService } from '../../../core/services/ITimestampService';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { StorageError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { Tokens } from '../../../shared/tokens';
import {
  type DecisionSimulation,
  type DecisionStatus,
  DecisionTokens,
  type IDecisionRecordRepository,
  type IDecisionRepository,
  Proposal,
  type ProposalId,
  type ProposalValidator,
} from '../../../simulations/decision';
import type { SubmitProposalCommand } from '../../commands/decision';
import { publishAfterSave } from '../../events/decision';
import type { IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';
import type { ICommandHandler } from '../CommandBus';
import { loadPreVoteDecision } from './loadPreVoteDecision';

export interface SubmitProposalResult {
  readonly simulationId: SimulationId;
  readonly proposalId: ProposalId;
  readonly title: string;
  readonly status: DecisionStatus;
}

@injectable()
export class SubmitProposalHandler
  implements ICommandHandler<SubmitProposalCommand, SubmitProposalResult>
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
    @inject(DecisionTokens.DecisionProposalValidator.symbol)
    private readonly validator: Pick<ProposalValidator, 'validateProposal'>,
    @inject(Tokens.CryptoService.symbol)
    private readonly cryptoService: ICryptoService,
    @inject(Tokens.TimestampService.symbol)
    private readonly timestampService: ITimestampService,
    @inject(Tokens.EventBus.symbol) private readonly eventBus: IEventBus,
    @inject(Tokens.Logger.symbol) private readonly logger: ILogger
  ) {}

  public async handle(
    command: SubmitProposalCommand
  ): Promise<Result<SubmitProposalResult, Error>> {
    const { agentId, title, textContent, category } = command;
    const active = await loadPreVoteDecision(
      agentId,
      this.agentRepo,
      this.decisionRepo
    );
    if (active.isErr()) return err(active.error);
    const decision = active.value;

    const created = await this.createProposal(decision, {
      agentId,
      title,
      textContent,
      ...(category === undefined ? {} : { category }),
    });
    if (created.isErr()) return err(created.error);
    const proposal = created.value;

    const updated = decision.recordProposal(proposal);
    if (updated.isErr()) return err(updated.error);
    const stored = await this.proposalRepo.save(proposal);
    if (stored.isErr()) return err(stored.error);
    const saved = await this.decisionRepo.save(updated.value);
    if (saved.isErr()) return err(saved.error);

    await publishAfterSave(
      {
        eventId: `${proposal.id}:DecisionProposalSubmitted`,
        eventType: 'DecisionProposalSubmitted',
        timestamp: proposal.timestamp,
        aggregateId: decision.id,
        data: { proposalId: proposal.id, agentId },
      },
      this.eventBus,
      this.logger
    );
    return ok({
      simulationId: decision.id,
      proposalId: proposal.id,
      title: proposal.title,
      status: updated.value.status,
    });
  }

  private async createProposal(
    decision: DecisionSimulation,
    fields: SubmitProposalCommand
  ) {
    const records = await this.proposalRepo.findByIds(decision.proposalIds);
    if (records.isErr()) return err(records.error);
    const existing: Pick<Proposal, 'title'>[] = [];
    for (const id of decision.proposalIds) {
      const proposal = records.value.get(id);
      if (proposal === undefined) {
        return err(
          new StorageError('Could not read all active proposals', 'findByIds')
        );
      }
      existing.push(proposal);
    }

    return this.validator
      .validateProposal(fields, existing, decision.config)
      .andThen(() => TimestampGenerator.fromString(this.timestampService.now()))
      .andThen((timestamp) =>
        Proposal.create(
          { ...fields, simulationId: decision.id, timestamp },
          this.cryptoService
        )
      );
  }
}

import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import { ValidationError } from '../../../shared/errors';
import { err, propagateError, type Result } from '../../../shared/result';
import {
  type EvaluationId,
  EvaluationIdGenerator,
} from '../value-objects/EvaluationId';
import type { ProposalId } from '../value-objects/ProposalId';
import {
  createDecisionActionId,
  type DecisionActionParams,
  normalizeDecisionText,
} from './actionFields';

export const EVALUATION_ACTION_TYPE = 'evaluation';

export enum EvaluationSentiment {
  SUPPORTIVE = 'supportive',
  CRITICAL = 'critical',
  NEUTRAL = 'neutral',
}

const sentiments = Object.values(EvaluationSentiment);

export interface CreateEvaluationParams extends DecisionActionParams {
  readonly targetProposalId: ProposalId;
  readonly sentiment: EvaluationSentiment;
}

/**
 * An immutable assessment of a proposal in a decision simulation.
 *
 * @example
 * const result = Evaluation.create(params, cryptoService);
 * if (result.isOk()) console.log(result.value.sentiment);
 */
export class Evaluation implements IAction<EvaluationId> {
  public readonly actionType = EVALUATION_ACTION_TYPE;

  private constructor(
    public readonly id: EvaluationId,
    public readonly simulationId: SimulationId,
    public readonly agentId: AgentId,
    public readonly timestamp: Timestamp,
    public readonly targetProposalId: ProposalId,
    public readonly sentiment: EvaluationSentiment,
    public readonly textContent: string
  ) {
    Object.freeze(this);
  }

  /**
   * Validate the content and sentiment. The agent can assess their own proposal.
   *
   * @example
   * const result = Evaluation.create({
   *   simulationId, agentId, timestamp, targetProposalId,
   *   sentiment: EvaluationSentiment.SUPPORTIVE, textContent: 'The plan is clear.',
   * }, cryptoService);
   */
  public static create(
    params: CreateEvaluationParams,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<Evaluation, ValidationError> {
    const { simulationId, agentId, timestamp, targetProposalId, sentiment } =
      params;
    if (!sentiments.includes(sentiment)) {
      return err(
        new ValidationError('Use supportive, critical, or neutral', 'sentiment')
      );
    }
    const text = normalizeDecisionText(params.textContent, 'textContent');
    if (text.isErr()) return propagateError(text);

    return createDecisionActionId(
      {
        actionType: EVALUATION_ACTION_TYPE,
        simulationId,
        agentId,
        timestamp,
        targetProposalId,
        sentiment,
        textContent: text.value,
      },
      EvaluationIdGenerator,
      cryptoService
    ).map(
      (id) =>
        new Evaluation(
          id,
          simulationId,
          agentId,
          timestamp,
          targetProposalId,
          sentiment,
          text.value
        )
    );
  }
}

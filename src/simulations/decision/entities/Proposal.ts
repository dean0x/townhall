import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import type { ValidationError } from '../../../shared/errors';
import { ok, propagateError, type Result } from '../../../shared/result';
import {
  type ProposalId,
  ProposalIdGenerator,
} from '../value-objects/ProposalId';
import {
  createDecisionActionId,
  type DecisionActionParams,
  normalizeDecisionText,
} from './actionFields';

/** Action type for a proposal. */
export const PROPOSAL_ACTION_TYPE = 'proposal';

/** Input fields for a new proposal. */
export interface CreateProposalParams extends DecisionActionParams {
  readonly title: string;
  readonly category?: string;
}

/**
 * An immutable proposal for a decision simulation.
 *
 * @example
 * const result = Proposal.create(params, cryptoService);
 * if (result.isOk()) console.log(result.value.title);
 */
export class Proposal implements IAction<ProposalId> {
  public readonly actionType = PROPOSAL_ACTION_TYPE;

  private constructor(
    public readonly id: ProposalId,
    public readonly simulationId: SimulationId,
    public readonly agentId: AgentId,
    public readonly timestamp: Timestamp,
    public readonly title: string,
    public readonly textContent: string,
    public readonly category?: string
  ) {
    Object.freeze(this);
  }

  /**
   * Create a proposal and derive its ID from its normalized fields.
   * The trimmed title, text, and optional category allow 1–200, 1–10,000,
   * and 1–50 Unicode code points, respectively.
   *
   * @example
   * const result = Proposal.create({
   *   simulationId, agentId, timestamp,
   *   title: 'Pilot program', textContent: 'Start with one site.',
   * }, cryptoService);
   */
  public static create(
    params: CreateProposalParams,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<Proposal, ValidationError> {
    const { simulationId, agentId, timestamp } = params;
    const title = normalizeDecisionText(params.title, 'title');
    if (title.isErr()) return propagateError(title);
    const text = normalizeDecisionText(params.textContent, 'textContent');
    if (text.isErr()) return propagateError(text);
    const category =
      params.category === undefined
        ? ok(undefined)
        : normalizeDecisionText(params.category, 'category');
    if (category.isErr()) return propagateError(category);

    return createDecisionActionId(
      {
        actionType: PROPOSAL_ACTION_TYPE,
        simulationId,
        agentId,
        timestamp,
        title: title.value,
        textContent: text.value,
        category: category.value,
      },
      ProposalIdGenerator,
      cryptoService
    ).map(
      (id) =>
        new Proposal(
          id,
          simulationId,
          agentId,
          timestamp,
          title.value,
          text.value,
          category.value
        )
    );
  }
}

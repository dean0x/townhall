import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import { ValidationError } from '../../../shared/errors';
import { err, propagateError, type Result } from '../../../shared/result';
import {
  type ObjectionId,
  ObjectionIdGenerator,
} from '../value-objects/ObjectionId';
import type { ProposalId } from '../value-objects/ProposalId';
import {
  createDecisionActionId,
  type DecisionActionParams,
  normalizeDecisionText,
  validateDecisionIdentityField,
} from './actionFields';

/** Action type for an objection. */
export const OBJECTION_ACTION_TYPE = 'objection';

/** Severity levels for an objection. */
export enum ObjectionSeverity {
  BLOCKING = 'blocking',
  CONCERN = 'concern',
}

const severities = Object.values(ObjectionSeverity);

/** Input fields for a new objection. */
export interface CreateObjectionParams extends DecisionActionParams {
  readonly targetProposalId: ProposalId;
  readonly severity: ObjectionSeverity;
}

/**
 * An immutable record of an objection to a proposal.
 *
 * @example
 * const result = Objection.create(params, cryptoService);
 * if (result.isOk()) console.log(result.value.severity);
 */
export class Objection implements IAction<ObjectionId> {
  public readonly actionType = OBJECTION_ACTION_TYPE;

  private constructor(
    public readonly id: ObjectionId,
    public readonly simulationId: SimulationId,
    public readonly agentId: AgentId,
    public readonly timestamp: Timestamp,
    public readonly targetProposalId: ProposalId,
    public readonly severity: ObjectionSeverity,
    public readonly textContent: string
  ) {
    Object.freeze(this);
  }

  /**
   * Create an objection with 1 to 10,000 Unicode code points in the trimmed text.
   * An agent can object to their own proposal.
   *
   * @example
   * const result = Objection.create({
   *   simulationId, agentId, timestamp, targetProposalId,
   *   severity: ObjectionSeverity.BLOCKING, textContent: 'The cost is too high.',
   * }, cryptoService);
   */
  public static create(
    params: CreateObjectionParams,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<Objection, ValidationError> {
    const { simulationId, agentId, timestamp, targetProposalId, severity } =
      params;
    if (!severities.includes(severity)) {
      return err(new ValidationError('Use blocking or concern', 'severity'));
    }
    const text = normalizeDecisionText(params.textContent, 'textContent');
    if (text.isErr()) return propagateError(text);
    const target = validateDecisionIdentityField(
      targetProposalId,
      'targetProposalId'
    );
    if (target.isErr()) return propagateError(target);

    return createDecisionActionId(
      {
        actionType: OBJECTION_ACTION_TYPE,
        simulationId,
        agentId,
        timestamp,
        targetProposalId,
        severity,
        textContent: text.value,
      },
      ObjectionIdGenerator,
      cryptoService
    ).map(
      (id) =>
        new Objection(
          id,
          simulationId,
          agentId,
          timestamp,
          targetProposalId,
          severity,
          text.value
        )
    );
  }
}

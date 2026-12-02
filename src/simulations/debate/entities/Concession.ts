/**
 * ARCHITECTURE: Debate-specific entity for concessions implementing IAction
 * Pattern: Extends Argument with acknowledgment relationship data
 * Rationale: Tracks when agents accept or partially accept other arguments
 */

import type { ICryptoService } from '../../../core/services/ICryptoService';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import type { ArgumentId } from '../value-objects/ArgumentId';
import { Argument, type CreateArgumentParams } from './Argument';

/**
 * Action type constant for type discrimination
 */
export const CONCESSION_ACTION_TYPE = 'concession' as const;

export type ConcessionType = 'full' | 'partial' | 'conditional';

export const VALID_CONCESSION_TYPES: readonly ConcessionType[] = [
  'full',
  'partial',
  'conditional',
] as const;

export interface CreateConcessionParams extends CreateArgumentParams {
  readonly targetArgumentId: ArgumentId;
  readonly concessionType: ConcessionType;
  readonly conditions?: string;
  readonly explanation?: string;
}

/**
 * Concession entity representing acknowledgment of an argument in a debate.
 * Extends Argument and implements IAction through inheritance.
 */
export class Concession extends Argument {
  /**
   * Override action type for concessions.
   */
  public override readonly actionType = CONCESSION_ACTION_TYPE;

  private constructor(
    argument: Argument,
    public readonly targetArgumentId: ArgumentId,
    public readonly concessionType: ConcessionType,
    public readonly conditions?: string,
    public readonly explanation?: string
  ) {
    super(
      argument.id,
      argument.agentId,
      argument.type,
      argument.content,
      argument.timestamp,
      argument.simulationId,
      argument.metadata,
      argument.citationIds
    );
    Object.freeze(this);
  }

  public static override create(
    params: CreateConcessionParams,
    cryptoService: ICryptoService
  ): Result<Concession, ValidationError> {
    const concessionTypeValidation = Concession.validateConcessionType(
      params.concessionType
    );
    if (concessionTypeValidation.isErr()) {
      return err(concessionTypeValidation.error);
    }

    const conditionalValidation = Concession.validateConditionalRequirements(
      params.concessionType,
      params.conditions
    );
    if (conditionalValidation.isErr()) {
      return err(conditionalValidation.error);
    }

    const targetArgumentValidation = Concession.validateTargetArgument(
      params.targetArgumentId
    );
    if (targetArgumentValidation.isErr()) {
      return err(targetArgumentValidation.error);
    }

    const argumentResult = Argument.create(params, cryptoService);
    if (argumentResult.isErr()) {
      return err(argumentResult.error);
    }

    const concession = new Concession(
      argumentResult.value,
      params.targetArgumentId,
      params.concessionType,
      params.conditions,
      params.explanation
    );

    return ok(concession);
  }

  /**
   * Check if this concession targets a specific argument.
   *
   * @param argumentId - The argument ID to check against
   * @returns True if this concession targets the given argument
   */
  public isConcessionTo(argumentId: ArgumentId): boolean {
    return this.targetArgumentId === argumentId;
  }

  /**
   * Check if this is a conditional concession (with conditions attached).
   *
   * @returns True if concession type is 'conditional'
   */
  public isConditional(): boolean {
    return this.concessionType === 'conditional';
  }

  /**
   * Check if this is a partial concession (acknowledging part of the argument).
   *
   * @returns True if concession type is 'partial'
   */
  public isPartial(): boolean {
    return this.concessionType === 'partial';
  }

  /**
   * Check if this is a full concession (complete acknowledgment).
   *
   * @returns True if concession type is 'full'
   */
  public isFull(): boolean {
    return this.concessionType === 'full';
  }

  private static validateConcessionType(
    type: ConcessionType
  ): Result<void, ValidationError> {
    if (!VALID_CONCESSION_TYPES.includes(type)) {
      return err(
        new ValidationError(
          `Invalid concession type: ${type}. Must be one of: ${VALID_CONCESSION_TYPES.join(', ')}`
        )
      );
    }
    return ok(undefined);
  }

  private static validateConditionalRequirements(
    type: ConcessionType,
    conditions?: string
  ): Result<void, ValidationError> {
    if (
      type === 'conditional' &&
      (!conditions || conditions.trim().length === 0)
    ) {
      return err(
        new ValidationError('Conditional concessions must specify conditions')
      );
    }
    return ok(undefined);
  }

  private static validateTargetArgument(
    targetArgumentId: ArgumentId
  ): Result<void, ValidationError> {
    // Note: In a real implementation, we would check if the target argument exists
    // and belongs to the same simulation. This would require repository access,
    // which violates the "zero dependencies" rule for core entities.
    // This validation will be moved to the application layer.

    if (!targetArgumentId || targetArgumentId.length === 0) {
      return err(
        new ValidationError('Target argument ID is required for concessions')
      );
    }
    return ok(undefined);
  }
}

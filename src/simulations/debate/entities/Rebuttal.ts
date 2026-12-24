/**
 * ARCHITECTURE: Debate-specific entity for rebuttals implementing IAction
 * Pattern: Extends Argument with additional relationship data
 * Rationale: Maintains argument-to-argument relationships for debate structure
 */

import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import {
  type ArgumentId,
  ArgumentIdGenerator,
} from '../value-objects/ArgumentId';
import type { ArgumentType } from '../value-objects/ArgumentType';
import {
  Argument,
  type ArgumentContent,
  type ArgumentMetadata,
  type CreateArgumentParams,
} from './Argument';

/**
 * Action type constant for type discrimination
 */
export const REBUTTAL_ACTION_TYPE = 'rebuttal' as const;

export type RebuttalType = 'logical' | 'empirical' | 'methodological';

export const VALID_REBUTTAL_TYPES: readonly RebuttalType[] = [
  'logical',
  'empirical',
  'methodological',
] as const;

export interface CreateRebuttalParams extends CreateArgumentParams {
  readonly targetArgumentId: ArgumentId;
  readonly rebuttalType: RebuttalType;
}

/**
 * Rebuttal entity representing a counter-argument in a debate.
 * Extends Argument and implements IAction through inheritance.
 */
export class Rebuttal extends Argument {
  /**
   * Override action type for rebuttals.
   */
  public override readonly actionType = REBUTTAL_ACTION_TYPE;

  public readonly targetArgumentId: ArgumentId;
  public readonly rebuttalType: RebuttalType;

  private constructor(
    id: ArgumentId,
    agentId: AgentId,
    type: ArgumentType,
    content: ArgumentContent,
    timestamp: Timestamp,
    simulationId: SimulationId,
    metadata: ArgumentMetadata,
    targetArgumentId: ArgumentId,
    rebuttalType: RebuttalType,
    citationIds: readonly string[] = []
  ) {
    super(
      id,
      agentId,
      type,
      content,
      timestamp,
      simulationId,
      metadata,
      citationIds
    );
    this.targetArgumentId = targetArgumentId;
    this.rebuttalType = rebuttalType;
  }

  public static override create(
    params: CreateRebuttalParams,
    cryptoService: ICryptoService
  ): Result<Rebuttal, ValidationError> {
    const rebuttalTypeValidation = Rebuttal.validateRebuttalType(
      params.rebuttalType
    );
    if (rebuttalTypeValidation.isErr()) {
      return err(rebuttalTypeValidation.error);
    }

    const targetArgumentValidation = Rebuttal.validateTargetArgument(
      params.targetArgumentId,
      params.agentId
    );
    if (targetArgumentValidation.isErr()) {
      return err(targetArgumentValidation.error);
    }

    // Generate content-addressed ID including rebuttal data using injected crypto service
    const contentString = JSON.stringify({
      type: params.type,
      content: params.content,
      agentId: params.agentId,
      simulationId: params.simulationId,
      timestamp: params.timestamp,
      targetArgumentId: params.targetArgumentId,
      rebuttalType: params.rebuttalType,
    });

    const id =
      params.id ??
      ArgumentIdGenerator.fromContent(contentString, cryptoService);

    const metadata = {
      hash: id,
      shortHash: ArgumentIdGenerator.getShortHash(id),
      sequenceNumber: params.sequenceNumber ?? 0,
    };

    const rebuttal = new Rebuttal(
      id,
      params.agentId,
      params.type,
      params.content,
      params.timestamp,
      params.simulationId,
      metadata,
      params.targetArgumentId,
      params.rebuttalType,
      params.citationIds || []
    );

    Object.freeze(rebuttal);
    return ok(rebuttal);
  }

  /**
   * Check if this rebuttal targets a specific argument.
   *
   * @param argumentId - The argument ID to check against
   * @returns True if this rebuttal targets the given argument
   */
  public isRebuttalTo(argumentId: ArgumentId): boolean {
    return this.targetArgumentId === argumentId;
  }

  private static validateRebuttalType(
    type: RebuttalType
  ): Result<void, ValidationError> {
    if (!VALID_REBUTTAL_TYPES.includes(type)) {
      return err(
        new ValidationError(
          `Invalid rebuttal type: ${type}. Must be one of: ${VALID_REBUTTAL_TYPES.join(', ')}`
        )
      );
    }
    return ok(undefined);
  }

  private static validateTargetArgument(
    targetArgumentId: ArgumentId,
    _agentId: string
  ): Result<void, ValidationError> {
    // Note: In a real implementation, we would check if the target argument exists
    // and belongs to the same simulation. This would require repository access,
    // which violates the "zero dependencies" rule for core entities.
    // This validation will be moved to the application layer.

    if (!targetArgumentId || targetArgumentId.length === 0) {
      return err(
        new ValidationError('Target argument ID is required for rebuttals')
      );
    }
    return ok(undefined);
  }
}

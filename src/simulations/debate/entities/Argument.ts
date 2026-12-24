/**
 * ARCHITECTURE: Debate-specific domain entity implementing IAction
 * Pattern: Immutable entity with factory method
 * Rationale: Content-addressed arguments ensure data integrity
 */

import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import { ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import {
  type ArgumentId,
  ArgumentIdGenerator,
} from '../value-objects/ArgumentId';
import { ArgumentType } from '../value-objects/ArgumentType';

/**
 * Action type constant for type discrimination
 */
export const ARGUMENT_ACTION_TYPE = 'argument' as const;

export interface DeductiveStructure {
  readonly premises: readonly string[];
  readonly conclusion: string;
  readonly form?: string;
}

export interface InductiveStructure {
  readonly observations: readonly string[];
  readonly generalization: string;
  readonly confidence?: number;
}

export interface Evidence {
  readonly source: string;
  readonly citation?: string;
  readonly relevance: string;
}

export interface EmpiricalStructure {
  readonly evidence: readonly Evidence[];
  readonly claim: string;
  readonly methodology?: string;
}

export type ArgumentStructure =
  | DeductiveStructure
  | InductiveStructure
  | EmpiricalStructure;

export interface ArgumentContent {
  readonly text: string;
  readonly structure: ArgumentStructure;
}

export interface ArgumentMetadata {
  readonly hash: string;
  readonly shortHash: string;
  readonly sequenceNumber: number;
}

export interface CreateArgumentParams {
  /** The stored ID, for an argument from storage. Without it, the content gives the ID. */
  readonly id?: ArgumentId;
  readonly agentId: AgentId;
  readonly type: ArgumentType;
  readonly content: ArgumentContent;
  readonly simulationId: SimulationId;
  readonly timestamp: Timestamp;
  readonly sequenceNumber?: number;
  readonly citationIds?: readonly string[]; // Array of citation IDs referenced by this argument
}

/**
 * Argument entity representing a position in a debate.
 * Implements IAction for generic simulation handling.
 */
export class Argument implements IAction<ArgumentId> {
  /**
   * Action type discriminator for IAction interface.
   * Used for type narrowing in generic handlers.
   * Declared as string to allow subclass overrides (Rebuttal, Concession).
   */
  public readonly actionType: string = ARGUMENT_ACTION_TYPE;

  protected constructor(
    public readonly id: ArgumentId,
    public readonly agentId: AgentId,
    public readonly type: ArgumentType,
    public readonly content: ArgumentContent,
    public readonly timestamp: Timestamp,
    public readonly simulationId: SimulationId,
    public readonly metadata: ArgumentMetadata,
    public readonly citationIds: readonly string[] = []
  ) {
    // Note: Object.freeze(this) moved to static create methods for inheritance support
  }

  /**
   * IAction.textContent implementation.
   * Returns the human-readable text portion of the argument content.
   */
  public get textContent(): string {
    return this.content.text;
  }

  public static create(
    params: CreateArgumentParams,
    cryptoService: ICryptoService
  ): Result<Argument, ValidationError> {
    // Validate argument structure based on type
    const validationResult = Argument.validateStructure(
      params.type,
      params.content.structure
    );
    if (validationResult.isErr()) {
      return err(validationResult.error);
    }

    // Generate content-addressed ID using injected crypto service
    const contentString = JSON.stringify({
      type: params.type,
      content: params.content,
      agentId: params.agentId,
      simulationId: params.simulationId,
      timestamp: params.timestamp,
    });

    const id =
      params.id ??
      ArgumentIdGenerator.fromContent(contentString, cryptoService);

    const metadata: ArgumentMetadata = {
      hash: id,
      shortHash: ArgumentIdGenerator.getShortHash(id),
      sequenceNumber: params.sequenceNumber ?? 0,
    };

    const argument = new Argument(
      id,
      params.agentId,
      params.type,
      params.content,
      params.timestamp,
      params.simulationId,
      metadata,
      params.citationIds || []
    );

    Object.freeze(argument);
    return ok(argument);
  }

  private static validateStructure(
    type: ArgumentType,
    structure: ArgumentStructure
  ): Result<void, ValidationError> {
    switch (type) {
      case ArgumentType.DEDUCTIVE:
        return Argument.validateDeductiveStructure(
          structure as DeductiveStructure
        );
      case ArgumentType.INDUCTIVE:
        return Argument.validateInductiveStructure(
          structure as InductiveStructure
        );
      case ArgumentType.EMPIRICAL:
        return Argument.validateEmpiricalStructure(
          structure as EmpiricalStructure
        );
      default: {
        // Exhaustive check: will cause compile error if new ArgumentType is added
        const exhaustiveCheck: never = type;
        return err(
          new ValidationError(`Unknown argument type: ${exhaustiveCheck}`)
        );
      }
    }
  }

  private static validateDeductiveStructure(
    structure: DeductiveStructure
  ): Result<void, ValidationError> {
    if (!structure.premises || structure.premises.length < 2) {
      return err(
        new ValidationError('Deductive arguments require at least 2 premises')
      );
    }
    if (!structure.conclusion || structure.conclusion.trim().length === 0) {
      return err(
        new ValidationError('Deductive arguments require a conclusion')
      );
    }
    return ok(undefined);
  }

  private static validateInductiveStructure(
    structure: InductiveStructure
  ): Result<void, ValidationError> {
    if (!structure.observations || structure.observations.length < 2) {
      return err(
        new ValidationError(
          'Inductive arguments require at least 2 observations'
        )
      );
    }
    if (
      !structure.generalization ||
      structure.generalization.trim().length === 0
    ) {
      return err(
        new ValidationError('Inductive arguments require a generalization')
      );
    }
    if (
      structure.confidence !== undefined &&
      (structure.confidence < 0 || structure.confidence > 1)
    ) {
      return err(new ValidationError('Confidence must be between 0 and 1'));
    }
    return ok(undefined);
  }

  private static validateEmpiricalStructure(
    structure: EmpiricalStructure
  ): Result<void, ValidationError> {
    if (!structure.evidence || structure.evidence.length === 0) {
      return err(
        new ValidationError(
          'Empirical arguments require at least one piece of evidence'
        )
      );
    }
    if (!structure.claim || structure.claim.trim().length === 0) {
      return err(new ValidationError('Empirical arguments require a claim'));
    }

    for (let index = 0; index < structure.evidence.length; index++) {
      const evidence = structure.evidence[index];
      if (!evidence?.source || evidence.source.trim().length === 0) {
        return err(
          new ValidationError(`Evidence item ${index + 1} must have a source`)
        );
      }
      if (!evidence.relevance || evidence.relevance.trim().length === 0) {
        return err(
          new ValidationError(
            `Evidence item ${index + 1} must specify relevance`
          )
        );
      }
    }

    return ok(undefined);
  }
}

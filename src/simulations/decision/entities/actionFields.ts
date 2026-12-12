import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { canonicalJson } from '../../../shared/canonicalJson';
import { type InternalError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { hasControlChars } from '../../../shared/text';
import { ProposalIdGenerator } from '../value-objects/ProposalId';

/** Identity and text fields common to all decision actions. */
export type DecisionActionParams = Pick<
  IAction,
  'simulationId' | 'agentId' | 'timestamp' | 'textContent'
>;

export const MAX_RESOLUTION_NOTE_LENGTH = 1000;

const maxLengths = {
  title: 200,
  textContent: 10_000,
  category: 50,
  note: MAX_RESOLUTION_NOTE_LENGTH,
};

/** Trim decision text and check its control characters and Unicode code point count. */
export function normalizeDecisionText(
  value: unknown,
  field: keyof typeof maxLengths,
  limit = maxLengths[field]
): Result<string, ValidationError> {
  if (!Number.isInteger(limit) || limit < 1) {
    return err(
      new ValidationError(`${field} limit must be a positive integer`, field)
    );
  }
  if (typeof value !== 'string') {
    return err(new ValidationError(`${field} must be text`, field));
  }
  if (
    hasControlChars(value, {
      allowNewlineTab: field === 'textContent' || field === 'note',
    })
  ) {
    return err(new ValidationError(`${field} has a control character`, field));
  }

  const text = value.trim();
  const maxLength = Math.min(limit, maxLengths[field]);
  if (
    text.length === 0 ||
    text.length > 2 * maxLength ||
    Array.from(text).length > maxLength
  ) {
    return err(
      new ValidationError(
        `${field} must have 1 to ${maxLength} characters`,
        field
      )
    );
  }
  return ok(text);
}

const identityParsers = {
  simulationId: SimulationIdGenerator.fromHash,
  agentId: AgentIdGenerator.fromString,
  timestamp: TimestampGenerator.fromString,
  targetProposalId: ProposalIdGenerator.fromHash,
};

/** Check a required decision identity field with its value object parser. */
export function validateDecisionIdentityField(
  value: unknown,
  field: keyof typeof identityParsers
): Result<void, ValidationError> {
  if (typeof value !== 'string') {
    return err(new ValidationError(`${field} must be a string`, field));
  }

  const parsed = identityParsers[field](value);
  return parsed.isErr()
    ? err(new ValidationError(parsed.error.message, field))
    : ok(undefined);
}

type ContentIdGenerator<TId> = {
  fromContent(
    canonical: string,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<TId, InternalError | ValidationError>;
};

/**
 * Check the common identity fields and derive an ID from the canonical JSON.
 *
 * @example
 * const result = createDecisionActionId(identity, ProposalIdGenerator, cryptoService);
 */
export function createDecisionActionId<
  TId extends string,
  TIdentity extends DecisionActionParams & Pick<IAction, 'actionType'>,
>(
  identity: TIdentity,
  generator: ContentIdGenerator<TId>,
  cryptoService: Pick<ICryptoService, 'hash'>
): Result<TId, ValidationError> {
  return validateDecisionIdentityField(identity.simulationId, 'simulationId')
    .andThen(() => validateDecisionIdentityField(identity.agentId, 'agentId'))
    .andThen(() =>
      validateDecisionIdentityField(identity.timestamp, 'timestamp')
    )
    .andThen(() => canonicalJson(identity))
    .andThen((canonical) =>
      generator
        .fromContent(canonical, cryptoService)
        .mapErr((error) =>
          error instanceof ValidationError
            ? error
            : new ValidationError(error.message, 'id')
        )
    );
}

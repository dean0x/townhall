import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import { canonicalJson } from '../../../shared/canonicalJson';
import { type InternalError, ValidationError } from '../../../shared/errors';
import { err, ok, type Result } from '../../../shared/result';
import { hasControlChars } from '../../../shared/text';

export type DecisionActionParams = Pick<
  IAction,
  'simulationId' | 'agentId' | 'timestamp' | 'textContent'
>;

const maxLengths = { title: 200, textContent: 10_000, category: 50 };

export function normalizeDecisionText(
  value: unknown,
  field: keyof typeof maxLengths
): Result<string, ValidationError> {
  if (typeof value !== 'string') {
    return err(new ValidationError(`${field} must be text`, field));
  }
  if (hasControlChars(value, { allowNewlineTab: field === 'textContent' })) {
    return err(new ValidationError(`${field} has a control character`, field));
  }

  const text = value.trim();
  const maxLength = maxLengths[field];
  if (text.length < 1 || text.length > maxLength) {
    return err(
      new ValidationError(
        `${field} must have 1 to ${maxLength} characters`,
        field
      )
    );
  }
  return ok(text);
}

type ContentIdGenerator<TId> = {
  fromContent(
    canonical: string,
    cryptoService: Pick<ICryptoService, 'hash'>
  ): Result<TId, InternalError | ValidationError>;
};

export function createDecisionActionId<
  TId extends string,
  TIdentity extends DecisionActionParams & Pick<IAction, 'actionType'>,
>(
  identity: TIdentity,
  generator: ContentIdGenerator<TId>,
  cryptoService: Pick<ICryptoService, 'hash'>
): Result<TId, ValidationError> {
  return canonicalJson(identity).andThen((canonical) =>
    generator
      .fromContent(canonical, cryptoService)
      .mapErr((error) =>
        error instanceof ValidationError
          ? error
          : new ValidationError(error.message, 'id')
      )
  );
}

import type { ICryptoService } from '../core/services/ICryptoService';
import {
  ConflictError,
  InternalError,
  NotFoundError,
  ValidationError,
} from './errors';
import { err, ok, type Result, tryCatch } from './result';
import type { Brand } from './types';

export const CONTENT_ID_HASH_PATTERN = /^[a-f0-9]{64}$/;
const SHORT_HASH_LENGTH = 7;
const SHORT_HASH_PATTERN = new RegExp(`^[a-f0-9]{${SHORT_HASH_LENGTH},64}$`);

/** Create a factory for branded SHA-256 content IDs. */
export function createContentIdFactory<B extends string>(label: B) {
  type Id = Brand<string, B>;

  function fromHash(hash: unknown): Result<Id, ValidationError> {
    if (typeof hash !== 'string' || !CONTENT_ID_HASH_PATTERN.test(hash)) {
      return err(
        new ValidationError(`Invalid SHA-256 hash format for ${label}`)
      );
    }
    return ok(hash as Brand<string, B>);
  }

  return Object.freeze({
    fromContent(
      canonical: string,
      crypto: Pick<ICryptoService, 'hash'>
    ): Result<Id, InternalError | ValidationError> {
      return tryCatch(
        () => crypto.hash(canonical, 'sha256'),
        (error) =>
          new InternalError(
            `Could not compute content hash for ${label}`,
            error instanceof Error ? error : undefined
          )
      ).andThen(fromHash);
    },

    fromHash,

    /** Return a prefix for display. Use expandShortHash to resolve it. */
    getShortHash(id: Id): string {
      return id.slice(0, SHORT_HASH_LENGTH);
    },

    expandShortHash(
      prefix: unknown,
      ids: readonly Id[]
    ): Result<Id, ValidationError | NotFoundError | ConflictError> {
      if (typeof prefix !== 'string' || !SHORT_HASH_PATTERN.test(prefix)) {
        return err(
          new ValidationError(`Invalid short hash format for ${label}`)
        );
      }

      let match: Id | undefined;
      for (let i = 0, count = ids.length; i < count; i++) {
        const id = ids[i];
        if (id === undefined || !id.startsWith(prefix)) continue;
        if (match !== undefined) {
          return err(
            new ConflictError(`Ambiguous ${label} prefix '${prefix}'`)
          );
        }
        match = id;
      }

      return match === undefined
        ? err(new NotFoundError(label, prefix))
        : ok(match);
    },
  });
}

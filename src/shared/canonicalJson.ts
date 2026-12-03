import { ValidationError } from './errors';
import { err, ok, propagateError, type Result, tryCatch } from './result';

const MAX_DEPTH = 64;
const MAX_ARRAY_LENGTH = 0xffff_ffff;

type JsonResult = Result<string, ValidationError>;

/**
 * Serialize plain JSON data with object keys in UTF-16 code unit order.
 * Omit undefined object members. Use null for undefined or absent array items.
 * Return an error for unsupported values, accessors, or more than 64 levels.
 */
export function canonicalJson(value: unknown): JsonResult {
  return tryCatch(
    () => serialize(value, MAX_DEPTH),
    () => new ValidationError('Could not read canonical JSON input')
  ).andThen((result) => result);
}

function serialize(value: unknown, remainingDepth: number): JsonResult {
  if (typeof value === 'number' && !Number.isFinite(value)) {
    return err(new ValidationError('Canonical JSON requires finite numbers'));
  }
  if (
    value === null ||
    typeof value === 'boolean' ||
    typeof value === 'number' ||
    typeof value === 'string'
  ) {
    return ok(JSON.stringify(value));
  }
  if (typeof value !== 'object') {
    return err(new ValidationError('Unsupported canonical JSON value'));
  }
  if (remainingDepth === 0) {
    return err(new ValidationError('Canonical JSON exceeds the depth limit'));
  }
  if (Array.isArray(value)) {
    return serializeArray(value, remainingDepth - 1);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) {
    return err(new ValidationError('Canonical JSON requires plain objects'));
  }
  return serializeObject(value, remainingDepth - 1);
}

function readOwnValue(
  object: object,
  key: string | number
): Result<unknown, ValidationError> {
  const member = Object.getOwnPropertyDescriptor(object, key);
  if (member === undefined) return ok(undefined);
  if (!Object.hasOwn(member, 'value')) {
    return err(new ValidationError('Canonical JSON does not accept accessors'));
  }
  return ok(member.value);
}

function serializeObject(value: object, remainingDepth: number): JsonResult {
  const entries: string[] = [];
  // Write keys directly. JSON.stringify puts integer keys in numeric order.
  for (const key of Object.keys(value).sort()) {
    const property = readOwnValue(value, key);
    if (property.isErr()) return propagateError(property);
    if (property.value === undefined) continue;

    const entry = serialize(property.value, remainingDepth);
    if (entry.isErr()) return entry;
    entries.push(`${JSON.stringify(key)}:${entry.value}`);
  }
  return ok(`{${entries.join(',')}}`);
}

function serializeArray(
  value: readonly unknown[],
  remainingDepth: number
): JsonResult {
  const count: unknown = Object.getOwnPropertyDescriptor(
    value,
    'length'
  )?.value;
  if (
    typeof count !== 'number' ||
    !Number.isInteger(count) ||
    count < 0 ||
    count > MAX_ARRAY_LENGTH
  ) {
    return err(new ValidationError('Invalid array length for canonical JSON'));
  }

  const entries: string[] = [];
  for (let index = 0; index < count; index++) {
    const entry = readOwnValue(value, index).andThen((item) =>
      serialize(item === undefined ? null : item, remainingDepth)
    );
    if (entry.isErr()) return entry;
    entries.push(entry.value);
  }
  return ok(`[${entries.join(',')}]`);
}

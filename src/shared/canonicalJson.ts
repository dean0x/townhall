import { ValidationError } from './errors';
import { err, ok, propagateError, type Result, tryCatch } from './result';

const MAX_DEPTH = 64;
const MAX_INPUT_UNITS = 65_536;

type JsonResult = Result<string, ValidationError>;
type Reserve = (units: number) => boolean;

function sizeError(): JsonResult {
  return err(
    new ValidationError('Canonical JSON exceeds the input size limit')
  );
}

/**
 * Serialize plain JSON data with object keys in UTF-16 code unit order.
 * Omit undefined object members. Use null for undefined or absent array items.
 * Return an error for unsupported values, accessors, or more than 64 levels.
 * Allow 65,536 units per input: one per member, array slot, or UTF-16 code
 * unit in a key or string. Count each occurrence of a shared value.
 *
 * @example
 * const result = canonicalJson({ b: 2, a: 1 });
 * if (result.isOk()) {
 *   result.value; // '{"a":1,"b":2}'
 * }
 */
export function canonicalJson(value: unknown): JsonResult {
  let remaining = MAX_INPUT_UNITS;
  const reserve: Reserve = (units) => {
    remaining -= units;
    return remaining >= 0;
  };
  return tryCatch(
    () => serialize(value, MAX_DEPTH, reserve),
    () => new ValidationError('Could not read canonical JSON input')
  ).andThen((result) => result);
}

function serialize(
  value: unknown,
  remainingDepth: number,
  reserve: Reserve
): JsonResult {
  if (typeof value === 'string' && !reserve(value.length)) return sizeError();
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
    return serializeArray(value, remainingDepth - 1, reserve);
  }
  const prototype: unknown = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) {
    return err(new ValidationError('Canonical JSON requires plain objects'));
  }
  return serializeObject(value, remainingDepth - 1, reserve);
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

function serializeObject(
  value: object,
  remainingDepth: number,
  reserve: Reserve
): JsonResult {
  const keys = Object.keys(value);
  if (!reserve(keys.length) || keys.some((key) => !reserve(key.length))) {
    return sizeError();
  }
  const entries: string[] = [];
  // Write keys directly. JSON.stringify puts integer keys in numeric order.
  for (const key of keys.sort()) {
    const property = readOwnValue(value, key);
    if (property.isErr()) return propagateError(property);
    if (property.value === undefined) continue;

    const entry = serialize(property.value, remainingDepth, reserve);
    if (entry.isErr()) return entry;
    entries.push(`${JSON.stringify(key)}:${entry.value}`);
  }
  return ok(`{${entries.join(',')}}`);
}

function serializeArray(
  value: readonly unknown[],
  remainingDepth: number,
  reserve: Reserve
): JsonResult {
  const count: unknown = Object.getOwnPropertyDescriptor(
    value,
    'length'
  )?.value;
  if (typeof count !== 'number' || !Number.isInteger(count) || count < 0) {
    return err(new ValidationError('Invalid array length for canonical JSON'));
  }
  if (!reserve(count)) return sizeError();

  const entries: string[] = [];
  for (let index = 0; index < count; index++) {
    const entry = readOwnValue(value, index).andThen((item) =>
      serialize(item === undefined ? null : item, remainingDepth, reserve)
    );
    if (entry.isErr()) return entry;
    entries.push(entry.value);
  }
  return ok(`[${entries.join(',')}]`);
}

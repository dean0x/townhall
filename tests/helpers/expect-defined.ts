import assert from 'node:assert/strict';

export function expectDefined<T>(value: T | undefined | null): T {
  assert(value !== undefined && value !== null, 'Expected a value');
  return value;
}

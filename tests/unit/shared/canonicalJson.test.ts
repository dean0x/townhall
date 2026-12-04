import { describe, expect, it, vi } from 'vitest';
import { canonicalJson } from '../../../src/shared/canonicalJson';
import { ValidationError } from '../../../src/shared/errors';
import { expectErr, expectOk } from '../../helpers/result-assertions';

function expectValidationError(value: unknown): void {
  const result = canonicalJson(value);
  expect(result.isErr()).toBe(true);
  expect(expectErr(result)).toBeInstanceOf(ValidationError);
}

describe('canonicalJson', () => {
  it('returns the same JSON for different key orders at each depth', () => {
    const first = { z: true, a: [{ y: 2, x: 1 }, { b: 0 }] };
    const second = { a: [{ x: 1, y: 2 }, { b: 0 }], z: true };
    const expected = '{"a":[{"x":1,"y":2},{"b":0}],"z":true}';

    expect([
      expectOk(canonicalJson(first)),
      expectOk(canonicalJson(second)),
    ]).toEqual([expected, expected]);
  });

  it('sorts integer keys in lexicographic order', () => {
    const result = canonicalJson({ 2: 'two', 10: 'ten', 1: 'one' });

    expect(expectOk(result)).toBe('{"1":"one","10":"ten","2":"two"}');
  });

  it('sorts object keys in UTF-16 code unit order', () => {
    const result = canonicalJson({ a: 1, B: 2, '😀': 3, '｡': 4 });

    expect(expectOk(result)).toBe('{"B":2,"a":1,"😀":3,"｡":4}');
  });

  it('omits undefined members without removing array positions', () => {
    const result = canonicalJson({
      a: undefined,
      b: [{ c: undefined }, undefined, null],
    });

    expect(expectOk(result)).toBe('{"b":[{},null,null]}');
  });

  it('escapes keys and strings without changing their values', () => {
    const result = canonicalJson({ 'a"': '\nb\\' });

    expect(expectOk(result)).toBe('{"a\\"":"\\nb\\\\"}');
  });

  it('preserves an own __proto__ key as data', () => {
    const value: unknown = JSON.parse('{"z":true,"__proto__":{"b":1}}');

    expect(expectOk(canonicalJson(value))).toBe(
      '{"__proto__":{"b":1},"z":true}'
    );
  });

  it.each([NaN, Infinity, -Infinity])(
    'rejects a nested non-finite number (%s)',
    (number) => {
      expectValidationError({ numbers: [0, number] });
    }
  );

  it.each([undefined, 1n, new Date(0)])(
    'rejects a non-JSON value (%s)',
    (value) => {
      expectValidationError(value);
    }
  );

  it('rejects enumerable accessors without calling them', () => {
    const read = vi.fn(() => 'value');
    const value = Object.defineProperty({}, 'field', {
      enumerable: true,
      get: read,
    });

    expectValidationError(value);
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects an array index getter and does not call it', () => {
    const read = vi.fn();
    const value = Object.defineProperty([0], 0, {
      enumerable: true,
      get: read,
    });

    expectValidationError(value);
    expect(read).not.toHaveBeenCalled();
  });

  it('rejects circular values', () => {
    const value: Record<string, unknown> = {};
    value.next = value;

    expectValidationError(value);
  });

  it('accepts 64 nested containers and rejects the next level', () => {
    const nested = Array.from({ length: 64 }).reduce<unknown>(
      (child) => [child],
      null
    );

    expect(expectOk(canonicalJson(nested))).toBe(JSON.stringify(nested));
    expectValidationError([nested]);
  });

  it('counts keys, members, array slots, and string length across the input', () => {
    const key = 'record';
    const text = 'a'.repeat(65_536 - key.length - 2);
    const atLimit = { [key]: [text] };

    expect(expectOk(canonicalJson(atLimit))).toBe(JSON.stringify(atLimit));
    expectValidationError({ [key]: [`${text}a`] });
  });

  it('counts unused array positions and repeated values', () => {
    const row = [null, 'x'.repeat(32_768)];
    const sparse: unknown[] = [];
    sparse.length = 65_537;

    expectValidationError(sparse);
    expectValidationError([row, row]);
  });

  it('counts the keys of omitted members', () => {
    expectValidationError({ ['x'.repeat(65_536)]: undefined });
  });

  it('rejects an array that reports an invalid length', () => {
    const value = new Proxy([], {
      getOwnPropertyDescriptor: () => ({
        configurable: false,
        enumerable: false,
        writable: true,
        value: -1,
      }),
    });

    expectValidationError(value);
  });

  it('returns a validation error if object inspection fails', () => {
    const { proxy, revoke } = Proxy.revocable({}, {});
    revoke();

    expectValidationError(proxy);
  });
});

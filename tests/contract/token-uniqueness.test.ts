import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InjectionToken } from '../../src/shared/injection';
import { Tokens as FrameworkTokens } from '../../src/shared/tokens';
import { DebateTokens } from '../../src/simulations/debate/tokens';
import { DecisionTokens } from '../../src/simulations/decision/tokens';

const tokenSets = [FrameworkTokens, DebateTokens, DecisionTokens];
const decisionEntries: [string, InjectionToken<unknown>][] =
  Object.entries(DecisionTokens);

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  return values.filter((value) => {
    if (seen.has(value)) return true;
    seen.add(value);
    return false;
  });
}

describe('Injection token contract', () => {
  it('uses unique keys across the framework, debate, and decision sets', () => {
    expect(
      duplicates(tokenSets.flatMap((tokens) => Object.keys(tokens)))
    ).toEqual([]);
  });

  it('uses unique descriptions across the framework, debate, and decision sets', () => {
    const descriptions = tokenSets.flatMap((tokens) =>
      Object.values<InjectionToken<unknown>>(tokens).map(
        (token) => token.description
      )
    );

    expect(duplicates(descriptions)).toEqual([]);
  });

  it('uses flat decision tokens with a Decision prefix on keys and descriptions', () => {
    for (const [key, token] of decisionEntries) {
      expect(key).toMatch(/^Decision/);
      expect(token).toBeInstanceOf(InjectionToken);
      expect(token.description).toMatch(/^Decision/);
    }
  });

  it('defines decision tokens without placeholders or lint suppressions', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../src/simulations/decision/tokens.ts'),
      'utf8'
    );

    expect(source).not.toMatch(
      /\b(?:interface|placeholder|eslint-disable|biome-ignore)\b/i
    );
    expect(source.match(/\bcreateToken\s*[<(]/g) ?? []).toHaveLength(
      decisionEntries.length
    );
  });
});

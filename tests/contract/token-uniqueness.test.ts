import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { InjectionToken } from '../../src/shared/injection';
import { Tokens as FrameworkTokens } from '../../src/shared/tokens';
import { DebateTokens } from '../../src/simulations/debate/tokens';
import { DecisionTokens } from '../../src/simulations/decision/tokens';

const tokenSets = [FrameworkTokens, DebateTokens, DecisionTokens];

function expectDecisionTokens(
  tokens: Readonly<Record<string, InjectionToken<unknown>>>
): void {
  for (const [key, token] of Object.entries(tokens)) {
    expect(key, 'Decision token key').toMatch(/^Decision/);
    expect(token).toBeInstanceOf(InjectionToken);
    expect(token.description, 'Decision token description').toMatch(
      /^Decision/
    );
  }
}

function expectDecisionTokenSource(source: string): void {
  expect(source).not.toMatch(/^\s*(?:export\s+)?interface\s/m);
  expect(source).not.toMatch(/\b(?:eslint-disable|biome-ignore)\b/);
}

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

  it('defines the decision vote calculator token', () => {
    expect(DecisionTokens).toHaveProperty(
      'DecisionVoteCalculator.description',
      'DecisionVoteCalculator'
    );
  });

  it.each(['DecisionRelationshipBuilder', 'DecisionProposalValidator'])(
    'defines the %s token',
    (name) => {
      expect(DecisionTokens).toHaveProperty(`${name}.description`, name);
    }
  );

  it.each([
    'DecisionRepository',
    'DecisionProposalRepository',
    'DecisionEvaluationRepository',
    'DecisionObjectionRepository',
  ])('defines the %s token', (name) => {
    expect(DecisionTokens).toHaveProperty(`${name}.description`, name);
  });

  it.each([
    'DecisionApproveHandler',
    'DecisionDecideHandler',
    'DecisionGetHandler',
    'DecisionListProposalsHandler',
    'DecisionGetProposalEvaluationsHandler',
    'DecisionGetVotingStatusHandler',
  ])('defines the framework %s token', (name) => {
    expect(FrameworkTokens).toHaveProperty(`${name}.description`, name);
  });

  it('uses flat decision tokens with a Decision prefix on keys and descriptions', () => {
    expectDecisionTokens(DecisionTokens);
  });

  it('accepts a Decision prefix on both the key and description', () => {
    expectDecisionTokens({
      DecisionFixture: new InjectionToken('DecisionFixture'),
    });
  });

  it.each([
    { name: 'key', key: 'Fixture', description: 'DecisionFixture' },
    { name: 'description', key: 'DecisionFixture', description: 'Fixture' },
  ])(
    'rejects a decision token with a bad $name prefix',
    ({ name, key, description }) => {
      expect(() =>
        expectDecisionTokens({ [key]: new InjectionToken(description) })
      ).toThrow(`Decision token ${name}`);
    }
  );

  it.each([
    {
      name: 'interface and placeholder words',
      source: '// A service interface can provide a placeholder.',
    },
    {
      name: 'token factory examples',
      source: "// Example: createToken<Service>('DecisionService')",
    },
    {
      name: 'uppercase marker words',
      source: '// See ESLINT-DISABLE and BIOME-IGNORE in the guide.',
    },
  ])('allows comments with $name', ({ source }) => {
    expectDecisionTokenSource(source);
  });

  it('defines decision tokens without interface declarations or lint suppressions', () => {
    const source = readFileSync(
      resolve(import.meta.dirname, '../../src/simulations/decision/tokens.ts'),
      'utf8'
    );

    expectDecisionTokenSource(source);
  });
});

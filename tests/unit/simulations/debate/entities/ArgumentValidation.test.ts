import { expect, it } from 'vitest';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { Argument } from '../../../../../src/simulations/debate/entities/Argument';
import { ArgumentType } from '../../../../../src/simulations/debate/value-objects/ArgumentType';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../../helpers/result-assertions';

it('returns a validation error when an empirical evidence item is missing', () => {
  const crypto = new MockCryptoService();
  const evidence: { source: string; relevance: string }[] = [];
  evidence.length = 1;

  const result = Argument.create(
    {
      agentId: AgentIdGenerator.generate(crypto),
      simulationId: expectOk(SimulationIdGenerator.fromHash('a'.repeat(64))),
      timestamp: TimestampGenerator.now(),
      type: ArgumentType.EMPIRICAL,
      content: {
        text: 'The lamp is on.',
        structure: {
          claim: 'The lamp is on.',
          methodology: 'Observation',
          evidence,
        },
      },
    },
    crypto
  );

  expect(expectErr(result).message).toBe('Evidence item 1 must have a source');
});

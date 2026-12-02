import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  ArgumentNode,
  GetArgumentChainResult,
} from '../../../../src/application/handlers/GetArgumentChainHandler';
import type { IQueryBus } from '../../../../src/application/handlers/QueryBus';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { TraceCommand } from '../../../../src/interfaces/cli/commands/TraceCommand';
import { ok } from '../../../../src/shared/result';
import { Argument, ArgumentType } from '../../../../src/simulations/debate';
import type { ArgumentStructure } from '../../../../src/simulations/debate/entities/Argument';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectOk } from '../../../helpers/result-assertions';

const timestamp = TimestampGenerator.fromDate(
  new Date('2025-01-26T10:00:00.000Z')
);
const agentId = expectOk(
  AgentIdGenerator.fromString('12345678-1234-4234-8234-123456789abc')
);
const simulationId = expectOk(SimulationIdGenerator.fromHash('1'.repeat(64)));
const cryptoService = new MockCryptoService();

function node(
  type: ArgumentType,
  structure: ArgumentStructure,
  children: ArgumentNode[] = []
): ArgumentNode {
  const argument = expectOk(
    Argument.create(
      {
        type,
        content: { text: 'Full argument text.', structure },
        agentId,
        simulationId,
        timestamp,
      },
      cryptoService
    )
  );
  return { argument, children };
}

describe('TraceCommand', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prints the conclusion, generalization, and claim at their tree levels', async () => {
    const empirical = node(ArgumentType.EMPIRICAL, {
      evidence: [{ source: 'Power meter', relevance: 'Shows power use' }],
      claim: 'Lamp A uses less power.',
    });
    const inductive = node(
      ArgumentType.INDUCTIVE,
      {
        observations: ['Lamp A is on.', 'Lamp B is on.'],
        generalization: 'The lamps use the same switch.',
      },
      [empirical]
    );
    const sibling = node(ArgumentType.EMPIRICAL, {
      evidence: [{ source: 'Light meter', relevance: 'Shows light output' }],
      claim: 'Lamp A is brighter.',
    });
    const root = node(
      ArgumentType.DEDUCTIVE,
      {
        premises: ['The lamp has power.', 'The switch is closed.'],
        conclusion: 'The lamp is on.',
      },
      [inductive, sibling]
    );
    const chain: GetArgumentChainResult = {
      root,
      totalArguments: 4,
      maxDepthReached: 2,
    };
    const execute = vi.fn().mockResolvedValue(ok(chain));
    const queryBus: IQueryBus = { execute };
    const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
    const command = new TraceCommand(queryBus, {
      logger: { info: vi.fn(), error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
      exitOnError: false,
    }).build();

    await command.parseAsync([root.argument.id], { from: 'user' });

    expect(execute.mock.calls).toEqual([
      [
        expect.objectContaining({
          rootArgumentId: root.argument.id,
          includeMetadata: true,
        }),
        'GetArgumentChainQuery',
      ],
    ]);
    const date = new Date(timestamp).toLocaleString();
    expect(consoleLog.mock.calls).toEqual([
      [''],
      [`Argument Chain: ${root.argument.metadata.shortHash}`],
      ['Total arguments: 4 | Max depth: 2'],
      [''],
      [`└── [${root.argument.metadata.shortHash}] 12345678 (deductive)`],
      ['    The lamp is on.'],
      [`    ${date}`],
      [
        `    ├── [${inductive.argument.metadata.shortHash}] 12345678 (inductive)`,
      ],
      ['    │   The lamps use the same switch.'],
      [`    │   ${date}`],
      [
        `    │   └── [${empirical.argument.metadata.shortHash}] 12345678 (empirical)`,
      ],
      ['    │       Lamp A uses less power.'],
      [`    │       ${date}`],
      [`    └── [${sibling.argument.metadata.shortHash}] 12345678 (empirical)`],
      ['        Lamp A is brighter.'],
      [`        ${date}`],
      [''],
    ]);
  });
});

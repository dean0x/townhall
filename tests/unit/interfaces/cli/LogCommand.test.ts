import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebateHistoryResult } from '../../../../src/application/handlers/GetDebateHistoryHandler';
import type { IQueryBus } from '../../../../src/application/handlers/QueryBus';
import type { SimulationSummary } from '../../../../src/core/simulation/ISimulation';
import {
  SimulationTypeFactory,
  type SimulationTypeName,
} from '../../../../src/core/simulation/SimulationType';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import { LogCommand } from '../../../../src/interfaces/cli/commands/LogCommand';
import { NotFoundError, StorageError } from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import { expectOk } from '../../../helpers/result-assertions';

const timestamp = '2025-01-26T10:00:00.000Z';
const history: DebateHistoryResult = {
  simulationId: 'sim-1',
  topic: 'Lamp\n tests',
  status: 'active',
  participantCount: 2,
  argumentCount: 2,
  arguments: [
    {
      id: '1111111a',
      shortHash: '111\n111',
      agentName: 'Alice\n Lee',
      type: 'deductive',
      preview: 'The lamp\n is on.',
      timestamp,
      sequenceNumber: 1,
    },
    {
      id: '2222222b',
      shortHash: '2222222',
      agentName: 'Bob',
      type: 'inductive',
      preview: 'Both lamps use the same switch.',
      timestamp,
      sequenceNumber: 2,
    },
  ],
};

const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
const summary: SimulationSummary = {
  id,
  type: SimulationTypeFactory.DEBATE,
  topic: history.topic,
  status: history.status,
  createdAt: expectOk(TimestampGenerator.fromString(timestamp)),
  participantCount: 2,
};

function setup(result: unknown = history, type: SimulationTypeName = 'debate') {
  const execute = vi.fn().mockResolvedValue(ok(result));
  const getActiveSummary = vi
    .fn()
    .mockResolvedValue(
      ok({ ...summary, type: SimulationTypeFactory.create(type) })
    );
  const queryBus: IQueryBus = { execute };
  const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const command = new LogCommand({ getActiveSummary }, queryBus, {
    logger: {
      info: vi.fn(),
      error: vi.fn(),
      warn: vi.fn(),
      debug: vi.fn(),
      child: vi.fn(),
    },
    exitOnError: false,
  })
    .build()
    .exitOverride()
    .configureOutput({ writeErr: consoleError });

  return { command, execute, consoleLog, consoleError, getActiveSummary };
}

function expectedListOutput() {
  const date = new Date(timestamp).toLocaleString();
  return [
    ['Debate: Lamp\\u000a\\u2028tests [active]'],
    ['Participants: 2 | Arguments: 2'],
    [''],
    [`1. [111\\u000a111] Alice\\u000a\\u2028Lee (deductive) - ${date}`],
    ['   "The lamp\\u000a\\u2028is on."'],
    [''],
    [`2. [2222222] Bob (inductive) - ${date}`],
    ['   "Both lamps use the same switch."'],
    [''],
  ];
}

describe('LogCommand', () => {
  afterEach(() => vi.restoreAllMocks());

  it('prints the default list and requests history without relationships', async () => {
    const { command, execute, consoleLog } = setup();

    await command.parseAsync([], { from: 'user' });

    expect(execute.mock.calls).toEqual([
      [
        { includeRelationships: false, simulationId: id },
        'GetDebateHistoryQuery',
      ],
    ]);
    expect(consoleLog.mock.calls).toEqual(expectedListOutput());
  });

  it('prints the graph and requests history with relationships', async () => {
    const { command, execute, consoleLog } = setup({
      ...history,
      relationships: [{ fromId: '2222222b', toId: '1111111a', type: 'rebuts' }],
    });

    await command.parseAsync(['--graph'], { from: 'user' });

    expect(execute.mock.calls).toEqual([
      [
        { includeRelationships: true, simulationId: id },
        'GetDebateHistoryQuery',
      ],
    ]);
    expect(consoleLog.mock.calls).toEqual([
      ['Debate: Lamp\\u000a\\u2028tests [active]'],
      ['Participants: 2 | Arguments: 2'],
      [''],
      ['111\\u000a111 (Alice\\u000a\\u2028Lee: deductive)'],
      ['  └── 2222222 (Bob: inductive)'],
    ]);
  });

  it('uses only JSON serialization for debate history in JSON mode', async () => {
    const { command, consoleLog } = setup();
    await command.parseAsync(['--json'], { from: 'user' });
    expect(consoleLog).toHaveBeenCalledExactlyOnceWith(
      JSON.stringify(history, null, 2)
    );
  });

  it('prints the choice error and sends no query for an empty type option', async () => {
    const { command, execute, consoleLog, consoleError } = setup();

    await expect(
      command.parseAsync(['--type', ''], { from: 'user' })
    ).rejects.toMatchObject({
      code: 'commander.invalidArgument',
    });

    expect(consoleError.mock.calls).toEqual([
      [
        "error: option '--type <type>' argument '' is invalid. Allowed choices are deductive, inductive, empirical.\n",
      ],
    ]);
    expect(consoleLog).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('shows a rejected type value on one line', async () => {
    const { command, execute, consoleError } = setup();
    await expect(
      command.parseAsync(['--type', 'park\u2028plan\nnotes'], { from: 'user' })
    ).rejects.toMatchObject({ code: 'commander.invalidArgument' });
    expect(consoleError).toHaveBeenCalledExactlyOnceWith(
      expect.stringContaining('park\\u2028plan\\u000anotes')
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it.each([
    ['type', ''],
    ['extra', 'true'],
    ['limit', '2.5'],
    ['limit', '2more'],
    ['limit', '1e2'],
    ['limit', '0'],
    ['limit', '1001'],
  ])('rejects %s=%j before the active lookup', async (option, value) => {
    const { command, execute, consoleError, getActiveSummary } = setup();
    command.setOptionValue(option, value);

    await command.parseAsync([], { from: 'user' });

    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Invalid input:')
    );
    expect(getActiveSummary).not.toHaveBeenCalled();
    expect(execute).not.toHaveBeenCalled();
  });

  it('trims and parses the debate agent and limit', async () => {
    const { command, execute } = setup();
    const agentFilter = 'd9428888-122b-4d77-8d4d-ea239a7e14e8';
    await command.parseAsync(
      ['--agent', ` ${agentFilter} `, '--limit', ' 2 '],
      { from: 'user' }
    );
    expect(execute).toHaveBeenCalledWith(
      expect.objectContaining({ agentFilter, limit: 2 }),
      'GetDebateHistoryQuery'
    );
  });

  it('shows one decision line per record with a short ID', async () => {
    const entries = [
      { id: '12345678', kind: 'proposal', text: 'Plant trees', timestamp },
      { id: '23456789', kind: 'evaluation', text: 'This helps.', timestamp },
      { id: '34567890', kind: 'objection', text: 'Check the cost.', timestamp },
    ];
    const { command, execute, consoleLog } = setup(
      { ...history, topic: 'Lamp tests', entries },
      'decision'
    );

    await command.parseAsync([], { from: 'user' });

    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { simulationId: id },
      'GetDecisionLogQuery'
    );
    expect(consoleLog.mock.calls).toEqual([
      ['Decision: Lamp tests'],
      ['[1234567] proposal: Plant trees'],
      ['[2345678] evaluation: This helps.'],
      ['[3456789] objection: Check the cost.'],
    ]);
  });

  it.each([
    ['--json'],
    ['--graph'],
    ['--agent', 'd9428888-122b-4d77-8d4d-ea239a7e14e8'],
    ['--type', 'deductive'],
    ['--limit', '2'],
  ])('rejects %s on a decision without a query', async (...args) => {
    const { command, execute, consoleError } = setup(
      { topic: 'Lamp tests', entries: [] },
      'decision'
    );
    await command.parseAsync(args, { from: 'user' });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('Log options apply only to debates')
    );
    expect(execute).not.toHaveBeenCalled();
  });

  it('keeps the debate query when no simulation is checked out', async () => {
    const { command, execute, getActiveSummary } = setup();
    getActiveSummary.mockResolvedValue(
      err(new NotFoundError('Simulation', 'active'))
    );
    await command.parseAsync([], { from: 'user' });
    expect(execute).toHaveBeenCalledExactlyOnceWith(
      { includeRelationships: false },
      'GetDebateHistoryQuery'
    );
  });

  it('reports an unreadable active state without a query', async () => {
    const { command, execute, getActiveSummary, consoleError } = setup();
    getActiveSummary.mockResolvedValue(
      err(new StorageError('Cannot read HEAD', 'read'))
    );
    await command.parseAsync([], { from: 'user' });
    expect(consoleError).toHaveBeenCalledWith(
      '❌ Storage error: Cannot read HEAD'
    );
    expect(execute).not.toHaveBeenCalled();
  });
});

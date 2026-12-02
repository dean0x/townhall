import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DebateHistoryResult } from '../../../../src/application/handlers/GetDebateHistoryHandler';
import type { IQueryBus } from '../../../../src/application/handlers/QueryBus';
import { LogCommand } from '../../../../src/interfaces/cli/commands/LogCommand';
import { ok } from '../../../../src/shared/result';

const timestamp = '2025-01-26T10:00:00.000Z';
const history: DebateHistoryResult = {
  simulationId: 'sim-1',
  topic: 'Lamp tests',
  status: 'active',
  participantCount: 2,
  argumentCount: 2,
  arguments: [
    {
      id: '1111111a',
      shortHash: '1111111',
      agentName: 'Alice',
      type: 'deductive',
      preview: 'The lamp is on.',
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

function setup(result: DebateHistoryResult = history) {
  const execute = vi.fn().mockResolvedValue(ok(result));
  const queryBus: IQueryBus = { execute };
  const consoleLog = vi.spyOn(console, 'log').mockImplementation(() => {});
  const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
  const info = vi.fn();
  const command = new LogCommand(queryBus, {
    logger: { info, error: vi.fn(), warn: vi.fn(), debug: vi.fn() },
    exitOnError: false,
  })
    .build()
    .exitOverride()
    .configureOutput({ writeErr: consoleError });

  return { command, execute, consoleLog, consoleError, info };
}

function expectedListOutput() {
  const date = new Date(timestamp).toLocaleString();
  return [
    ['Debate: Lamp tests [active]'],
    ['Participants: 2 | Arguments: 2'],
    [''],
    [`1. [1111111] Alice (deductive) - ${date}`],
    ['   "The lamp is on."'],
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
      [{ includeRelationships: false }, 'GetDebateHistoryQuery'],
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
      [{ includeRelationships: true }, 'GetDebateHistoryQuery'],
    ]);
    expect(consoleLog.mock.calls).toEqual([
      ['Debate: Lamp tests [active]'],
      ['Participants: 2 | Arguments: 2'],
      [''],
      ['1111111 (Alice: deductive)'],
      ['  └── 2222222 (Bob: inductive)'],
    ]);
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

  it('omits the type filter when the command receives an empty option value', async () => {
    const { command, execute, consoleLog, info } = setup();
    command.setOptionValue('type', '');

    await command.parseAsync([], { from: 'user' });

    expect(command.opts()).toMatchObject({ type: '' });
    expect(info).toHaveBeenCalledWith('Retrieving debate history', {
      options: { includeRelationships: false, jsonOutput: false },
    });
    expect(execute.mock.calls).toEqual([
      [{ includeRelationships: false }, 'GetDebateHistoryQuery'],
    ]);
    expect(consoleLog.mock.calls).toEqual(expectedListOutput());
  });
});

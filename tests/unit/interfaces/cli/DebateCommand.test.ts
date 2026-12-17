import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../../../src/application/handlers/CommandBus';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import {
  configureContainer,
  Tokens,
} from '../../../../src/interfaces/cli/container-config';
import { TownhallCLI } from '../../../../src/interfaces/cli/TownhallCLI';
import { ok } from '../../../../src/shared/result';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

function setup() {
  const { logger } = createDecisionHandlerFakes();
  const simulationId = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
  const handle = vi.fn(async ({ topic }: { topic: string }) =>
    ok({
      simulationId,
      topic,
      status: 'active',
      createdAt: '2026-12-04T12:00:00.000Z',
    })
  );
  const bus = new CommandBus();
  bus.register('InitializeDebateCommand', { handle });
  const cli = configureContainer()
    .registerInstance(Tokens.CommandBus.symbol, bus)
    .registerInstance(Tokens.Logger.symbol, logger)
    .resolve(TownhallCLI);
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return {
    run: (args: string[]) => cli.runWithoutExit(['node', 'townhall', ...args]),
    handle,
    output,
    errors,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('DebateCommand', () => {
  it('starts a debate and shows no round limit', async () => {
    const { run, handle, output } = setup();
    await run(['debate', '  Park rules  ']);

    expect(handle).toHaveBeenCalledWith({ topic: 'Park rules' });
    expect(output).toHaveBeenCalledWith('✓ Debate simulation started');
    expect(output).toHaveBeenCalledWith('  Topic: Park rules');
    expect(output).not.toHaveBeenCalledWith(
      expect.stringContaining('Max Rounds')
    );
  });

  it('shows invisible topic characters as visible codes', async () => {
    const { run, output } = setup();
    await run(['debate', 'Park\u200b rules']);

    expect(output).toHaveBeenCalledWith('  Topic: Park\\u200b rules');
  });

  it('rejects the max rounds option', async () => {
    const { run, handle } = setup();
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('CLI exit');
    });
    await run(['debate', 'Park rules', '--max-rounds', '20']);

    expect(stderr).toHaveBeenCalledWith(
      expect.stringContaining("unknown option '--max-rounds'")
    );
    expect(exit).toHaveBeenCalledWith(1);
    expect(handle).not.toHaveBeenCalled();
  });

  it('lists the flat commands in top-level help', async () => {
    const { run } = setup();
    const stdout = vi.spyOn(process.stdout, 'write').mockReturnValue(true);
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('CLI exit');
    });
    await run(['--help']);

    expect(stdout).toHaveBeenCalledWith(
      expect.stringMatching(/debate <topic>\s+Start a new debate simulation/)
    );
    expect(stdout).toHaveBeenCalledWith(
      expect.stringMatching(
        /decision \[options\] <topic>\s+Start a decision simulation/
      )
    );
  });

  it('reports the old command as unknown', async () => {
    const { run, handle } = setup();
    vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    const result = await run(['simulate', 'debate', 'Park rules']);

    expect(expectErr(result).message).toContain("unknown command 'simulate'");
    expect(handle).not.toHaveBeenCalled();
  });
});

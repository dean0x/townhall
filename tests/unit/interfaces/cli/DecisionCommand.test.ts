import 'reflect-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CommandBus } from '../../../../src/application/handlers/CommandBus';
import { CreateDecisionHandler } from '../../../../src/application/handlers/decision/CreateDecisionHandler';
import {
  configureContainer,
  Tokens,
} from '../../../../src/interfaces/cli/container-config';
import { TownhallCLI } from '../../../../src/interfaces/cli/TownhallCLI';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';

function setup() {
  const { decisionRepo, cryptoService, timestampService, eventBus, logger } =
    createDecisionHandlerFakes();
  const handler = new CreateDecisionHandler(
    decisionRepo,
    cryptoService,
    timestampService,
    eventBus,
    logger
  );
  const handle = vi.spyOn(handler, 'handle');
  const bus = new CommandBus();
  bus.register('CreateDecisionCommand', handler);
  const cli = configureContainer()
    .registerInstance(Tokens.CommandBus.symbol, bus)
    .registerInstance(Tokens.Logger.symbol, logger)
    .resolve(TownhallCLI);
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return {
    run: (args: string[]) =>
      cli.runWithoutExit(['node', 'townhall', 'decision', ...args]),
    decisionRepo,
    handle,
    output,
    errors,
  };
}

afterEach(() => vi.restoreAllMocks());

describe('DecisionCommand', () => {
  it('stores the proposal minimum and makes the decision active', async () => {
    const { run, decisionRepo, output } = setup();
    await run(['  Park design  ', '--min-proposals', '4']);

    const saved = decisionRepo.create.mock.lastCall?.[0];
    expect(saved?.config.minProposalsBeforeVoting).toBe(4);
    expect(decisionRepo.switchActive).toHaveBeenCalledWith(saved?.id);
    expect(output).toHaveBeenCalledWith('  Topic: Park design');
  });

  it('shows invisible topic characters as visible codes', async () => {
    const { run, output } = setup();
    await run(['Park\u200b design']);

    expect(output).toHaveBeenCalledWith('  Topic: Park\\u200b design');
  });

  it('accepts 500 characters after trim and uses the default proposal minimum', async () => {
    const { run, decisionRepo } = setup();
    const topic = '🌳'.repeat(500);
    await run([` ${topic} `]);

    expect(decisionRepo.create.mock.lastCall?.[0]).toMatchObject({
      topic,
      config: { minProposalsBeforeVoting: 2 },
    });
  });

  it.each(['4.5', '4x', '1e2', ' 4', '4\n', '9007199254740992'])(
    'rejects integer input %j before dispatch',
    async (minimum) => {
      const { run, handle, errors } = setup();
      await run(['Park design', '--min-proposals', minimum]);

      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('Invalid input:')
      );
      expect(handle).not.toHaveBeenCalled();
    }
  );

  it.each(['   ', 'a'.repeat(501), '\tPark design', 'Park\u0085 design'])(
    'rejects topic %j before dispatch',
    async (topic) => {
      const { run, handle, errors } = setup();
      await run([topic]);

      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('Invalid input:')
      );
      expect(handle).not.toHaveBeenCalled();
    }
  );

  it('rejects the voting method option', async () => {
    const { run, handle } = setup();
    const stderr = vi.spyOn(process.stderr, 'write').mockReturnValue(true);
    vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('CLI exit');
    });
    await run(['Park design', '--voting-method', 'approval']);

    expect(stderr).toHaveBeenCalledWith(
      expect.stringContaining("unknown option '--voting-method'")
    );
    expect(handle).not.toHaveBeenCalled();
  });
});

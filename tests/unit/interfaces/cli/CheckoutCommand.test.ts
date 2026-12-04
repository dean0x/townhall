import { afterEach, describe, expect, it, vi } from 'vitest';
import { CheckoutCommand } from '../../../../src/interfaces/cli/commands/CheckoutCommand';
import { ok } from '../../../../src/shared/result';
import { createDecisionHandlerFakes } from '../../../helpers/decision-handler-fakes';

const id = 'a'.repeat(64);

function setup() {
  const { logger } = createDecisionHandlerFakes();
  const bus = { execute: vi.fn() };
  const command = new CheckoutCommand(bus, {
    logger,
    exitOnError: false,
  }).build();
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  const errors = vi.spyOn(console, 'error').mockImplementation(() => {});
  return { bus, command, output, errors };
}

afterEach(() => vi.restoreAllMocks());

describe('CheckoutCommand', () => {
  it.each(['short', 'z'.repeat(64), '   '])(
    'rejects an invalid ID: %j',
    async (input) => {
      const { bus, command, errors } = setup();
      await command.parseAsync([input], { from: 'user' });
      expect(bus.execute).not.toHaveBeenCalled();
      expect(errors).toHaveBeenCalledWith(
        expect.stringContaining('Invalid input:')
      );
    }
  );

  it('rejects an extra option', async () => {
    const { bus, command, errors } = setup();
    command.setOptionValue('extra', true);
    await command.parseAsync([id], { from: 'user' });
    expect(bus.execute).not.toHaveBeenCalled();
    expect(errors).toHaveBeenCalledWith(
      expect.stringContaining('Invalid input:')
    );
  });

  it('shows the full details for a debate', async () => {
    const { bus, command, output } = setup();
    bus.execute.mockResolvedValue(
      ok({
        id,
        type: 'debate',
        topic: 'Park rules',
        status: 'active',
        actionCount: 3,
      })
    );

    await command.parseAsync([id], { from: 'user' });

    expect(output.mock.calls).toEqual([
      [`✓ Switched to simulation '${id}'`],
      ['  Type: debate'],
      ['  Topic: Park rules'],
      ['  Status: active'],
      ['  Arguments: 3'],
    ]);
  });

  it('trims the ID and shows the decision topic on one line', async () => {
    const { bus, command, output } = setup();
    bus.execute.mockResolvedValue(
      ok({ id, type: 'decision', topic: 'Park​\nplan', status: 'voting' })
    );
    await command.parseAsync([` ${id} `], { from: 'user' });
    expect(bus.execute).toHaveBeenCalledWith(
      { simulationId: id },
      'CheckoutSimulationCommand'
    );
    expect(output.mock.calls).toEqual([
      [`✓ Switched to simulation '${id}'`],
      ['  Type: decision'],
      ['  Topic: Park\\u200b\\u000aplan'],
      ['  Status: voting'],
    ]);
  });
});

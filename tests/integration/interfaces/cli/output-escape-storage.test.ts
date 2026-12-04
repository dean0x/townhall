import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, it, vi } from 'vitest';
import type { GetDecisionLogResult } from '../../../../src/application/handlers/decision/GetDecisionLogHandler';
import { FileDecisionRecordRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRecordRepository';
import { proposalRecordCodec } from '../../../../src/infrastructure/storage/decision/schemas';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { LogCommand } from '../../../../src/interfaces/cli/commands/LogCommand';
import { ok } from '../../../../src/shared/result';
import { createDecisionWriteHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

it('shows a stored proposal title as visible text in log', async ({
  onTestFinished,
}) => {
  const path = await mkdtemp(join(tmpdir(), 'townhall-output-'));
  const output = vi.spyOn(console, 'log').mockImplementation(() => {});
  onTestFinished(() => {
    output.mockRestore();
    return rm(path, { recursive: true, force: true });
  });
  const { decision, proposal, cryptoService, logger } =
    createDecisionWriteHandlerFakes();
  const record = proposal(`Park${String.fromCodePoint(0x202e)} design`);
  const repo = new FileDecisionRecordRepository(
    new ObjectStorage(path),
    cryptoService,
    proposalRecordCodec
  );
  expectOk(await repo.save(record));
  const { id, title, timestamp } = expectOk(await repo.findById(record.id));
  const log: GetDecisionLogResult = {
    topic: title,
    entries: [{ id, kind: 'proposal', text: title, timestamp }],
  };
  const catalog = {
    getActiveSummary: async () => ok({ ...decision, participantCount: 0 }),
  };
  const bus = { execute: vi.fn().mockResolvedValue(ok(log)) };
  const command = new LogCommand(catalog, bus, {
    logger,
    exitOnError: false,
  }).build();

  await command.parseAsync([], { from: 'user' });

  expect(output.mock.calls).toEqual([
    ['Decision: Park\\u202e design'],
    [`[${id.slice(0, 7)}] proposal: Park\\u202e design`],
  ]);
});

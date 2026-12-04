import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import type { GetDecisionLogResult } from '../../../../src/application/handlers/decision/GetDecisionLogHandler';
import { FileDecisionRecordRepository } from '../../../../src/infrastructure/storage/decision/FileDecisionRecordRepository';
import { proposalRecordCodec } from '../../../../src/infrastructure/storage/decision/schemas';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import { LogCommand } from '../../../../src/interfaces/cli/commands/LogCommand';
import { escapeControl } from '../../../../src/interfaces/cli/output/escape';
import { ok } from '../../../../src/shared/result';
import { createDecisionWriteHandlerFakes } from '../../../helpers/decision-handler-fakes';
import { expectOk } from '../../../helpers/result-assertions';

describe('escapeControl', () => {
  it.each([
    ['C0 characters', [0x0000, 0x0009, 0x001f], '\\u0000\\u0009\\u001f'],
    ['DEL', [0x007f], '\\u007f'],
    ['C1 characters', [0x0080, 0x0085, 0x009f], '\\u0080\\u0085\\u009f'],
    [
      'U+202A to U+202E',
      [0x202a, 0x202b, 0x202c, 0x202d, 0x202e],
      '\\u202a\\u202b\\u202c\\u202d\\u202e',
    ],
    [
      'U+2066 to U+2069',
      [0x2066, 0x2067, 0x2068, 0x2069],
      '\\u2066\\u2067\\u2068\\u2069',
    ],
    ['U+200B to U+200D', [0x200b, 0x200c, 0x200d], '\\u200b\\u200c\\u200d'],
    ['U+2060', [0x2060], '\\u2060'],
    ['U+2028 and U+2029', [0x2028, 0x2029], '\\u2028\\u2029'],
    ['U+3164', [0x3164], '\\u3164'],
    ['U+2800', [0x2800], '\\u2800'],
  ])('shows %s as visible codes', (_name, codes, expected) => {
    expect(escapeControl(String.fromCodePoint(...codes))).toBe(expected);
  });

  it('shows newlines as visible codes in inline text', () => {
    expect(escapeControl('one\ntwo')).toBe('one\\u000atwo');
  });

  it('keeps line feeds but shows other non-printable characters in content', () => {
    const text = `one\r\n\ttwo${String.fromCodePoint(0x2028)}three\n`;

    expect(escapeControl(text, 'content')).toBe(
      'one\\u000d\n\\u0009two\\u2028three\n'
    );
  });

  it('keeps printable text unchanged', () => {
    const text = 'Proposal: café 📝 \\u000a';

    expect(escapeControl(text)).toBe(text);
  });
});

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

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { CLI_VERSION } from '../../../../src/interfaces/cli/version';

describe('CLI_VERSION', () => {
  it('equals the package.json version', () => {
    const { version } = JSON.parse(
      readFileSync(join(process.cwd(), 'package.json'), 'utf8')
    );
    expect(CLI_VERSION).toBe(version);
  });
});

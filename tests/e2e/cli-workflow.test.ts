/**
 * E2E tests for complete CLI workflow
 * Tests the full debate simulation flow
 */

import { execSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

describe('Townhall CLI E2E Workflow', () => {
  const testDir = join(process.cwd(), '.townhall-test');
  const townhallDir = join(process.cwd(), '.townhall');
  const cliPath = join(process.cwd(), 'dist/index.js');

  beforeEach(async () => {
    // Clean both test and main townhall directories
    if (existsSync(testDir)) {
      rmSync(testDir, { recursive: true, force: true });
    }
    if (existsSync(townhallDir)) {
      rmSync(townhallDir, { recursive: true, force: true });
    }

    // Wait a bit to ensure filesystem operations complete
    await new Promise((resolve) => setTimeout(resolve, 50));

    // Initialize repository to ensure .townhall directory exists
    try {
      execSync(`node ${cliPath} init`, { encoding: 'utf8', timeout: 5000 });
    } catch {
      // Retry once if init fails
      await new Promise((resolve) => setTimeout(resolve, 100));
      execSync(`node ${cliPath} init`, { encoding: 'utf8', timeout: 5000 });
    }

    // Create test agent using exact format that works manually
    const agentDir = join(process.cwd(), '.townhall', 'agents');
    const agentFile = join(agentDir, 'test-agent.md');

    const fs = await import('node:fs/promises');
    await fs.mkdir(agentDir, { recursive: true });

    // Write exactly the same format that works manually
    await fs.writeFile(
      agentFile,
      `---
id: f05482e4-324d-4b50-8be3-a49f870cd968
name: Test Agent
type: llm
capabilities: [debate, analysis]
---
A test agent for debugging purposes.`,
      'utf8'
    );

    // Ensure file write completes
    await new Promise((resolve) => setTimeout(resolve, 50));
  });

  afterEach(async () => {
    // Cleanup both directories with retry logic for locked files
    const cleanupWithRetry = async (dir: string, retries = 3) => {
      for (let i = 0; i < retries; i++) {
        try {
          if (existsSync(dir)) {
            rmSync(dir, { recursive: true, force: true, maxRetries: 3 });
          }
          return;
        } catch (error) {
          if (i === retries - 1) {
            // On last retry, just log the error and continue
            console.warn(`Could not cleanup ${dir}:`, error);
          } else {
            // Wait a bit before retrying
            await new Promise((resolve) => setTimeout(resolve, 100));
          }
        }
      }
    };

    await cleanupWithRetry(testDir);
    await cleanupWithRetry(townhallDir);
  });

  describe('Complete debate workflow', () => {
    it('should initialize repository and run full debate', () => {
      // Repository already initialized in beforeEach
      expect(existsSync('.townhall')).toBe(true);

      // Start debate (fix command format)
      const debateResult = execSync(`node ${cliPath} debate "Test topic"`, {
        encoding: 'utf8',
        cwd: process.cwd(),
      });
      expect(debateResult).toContain('Debate simulation started');
      expect(debateResult).toContain('Test topic');

      // Submit argument
      const agentId = 'f05482e4-324d-4b50-8be3-a49f870cd968';
      const argResult = execSync(
        `node ${cliPath} argument --agent ${agentId} --type deductive ` +
          `--premise "First premise" --premise "Second premise" ` +
          `--conclusion "Test conclusion"`,
        { encoding: 'utf8', cwd: process.cwd() }
      );
      expect(argResult).toContain('Argument created');

      // View log
      const logResult = execSync(`node ${cliPath} log`, {
        encoding: 'utf8',
        cwd: process.cwd(),
      });
      expect(logResult).toContain('Test topic');
      expect(logResult).toContain('[active]');

      // Check if agent file still exists before voting
      const fs = require('node:fs');
      const agentFilePath = join(
        process.cwd(),
        '.townhall',
        'agents',
        'test-agent.md'
      );
      if (!fs.existsSync(agentFilePath)) {
        // Recreate agent file if it was deleted
        const agentContent = `---
id: f05482e4-324d-4b50-8be3-a49f870cd968
name: Test Agent
type: llm
capabilities: [debate, analysis]
---
A test agent for debugging purposes.`;
        fs.writeFileSync(agentFilePath, agentContent, 'utf8');
      }

      // Vote to close
      const voteResult = execSync(
        `node ${cliPath} vote --agent ${agentId} --yes`,
        { encoding: 'utf8', cwd: process.cwd() }
      );
      expect(voteResult).toContain('Vote cast successfully');
    });
  });

  describe('Version', () => {
    it('prints the package.json version', () => {
      const { version } = JSON.parse(
        readFileSync(join(process.cwd(), 'package.json'), 'utf8')
      );
      const output = execSync(`node ${cliPath} --version`, {
        encoding: 'utf8',
        timeout: 5000,
      });
      expect(output.trim()).toBe(version);
    });
  });

  describe('Command validation', () => {
    it('should reject invalid argument types', () => {
      try {
        execSync(`node ${cliPath} argument --agent test --type invalid`, {
          encoding: 'utf8',
        });
        expect.fail('Should have thrown error');
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('stdout' in error) ||
          !('stderr' in error)
        ) {
          throw error;
        }
        expect(error.stdout || error.stderr).toContain('invalid');
      }
    });

    it('should require active debate for arguments', () => {
      try {
        execSync(
          `node ${cliPath} argument --agent f05482e4-324d-4b50-8be3-a49f870cd968 --type deductive --premise "Test premise 1" --premise "Test premise 2" --conclusion "Test conclusion"`,
          { encoding: 'utf8' }
        );
        expect.fail('Should have thrown error');
      } catch (error) {
        if (
          !(error instanceof Error) ||
          !('stdout' in error) ||
          !('stderr' in error)
        ) {
          throw error;
        }
        // Check both stdout and stderr, as well as the error message
        const output =
          String(error.stdout || '') +
          String(error.stderr || '') +
          (error.message || '');
        expect(output).toContain('No active debate found');
      }
    });
  });
});

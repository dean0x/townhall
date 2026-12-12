/**
 * Contract tests for command/query handlers
 * Ensures handlers conform to expected interfaces
 */

import 'reflect-metadata';
import { mkdir, writeFile } from 'node:fs/promises';
import { container } from 'tsyringe';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CreateArgumentCommand } from '../../src/application/commands/CreateArgumentCommand';
import type { InitializeDebateCommand } from '../../src/application/commands/InitializeDebateCommand';
import type { ICommandBus } from '../../src/application/handlers/CommandBus';
import type { DebateHistoryResult } from '../../src/application/handlers/GetDebateHistoryHandler';
import type { InitializeDebateResult } from '../../src/application/handlers/InitializeDebateHandler';
import type { IQueryBus } from '../../src/application/handlers/QueryBus';
import type { GetDebateHistoryQuery } from '../../src/application/queries/GetDebateHistoryQuery';
import type { AgentId } from '../../src/core/value-objects/AgentId';
import { AgentIdGenerator } from '../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../src/core/value-objects/SimulationId';
import {
  configureContainer,
  Tokens,
} from '../../src/interfaces/cli/container-config';
import { ConflictError, NotFoundError } from '../../src/shared/errors';
import { resolve } from '../../src/shared/injection';
import { err } from '../../src/shared/result';
import { ArgumentType } from '../../src/simulations/debate';
import * as debateRegistration from '../../src/simulations/debate/register';
import {
  EvaluationSentiment,
  ObjectionSeverity,
} from '../../src/simulations/decision';
import * as decisionRegistration from '../../src/simulations/decision/register';
import { expectErr, expectOk } from '../helpers/result-assertions';

describe('Simulation type registry contract', () => {
  beforeEach(() => container.reset());
  afterEach(() => vi.restoreAllMocks());

  it('binds one registry with both simulation types to its token', () => {
    const configured = configureContainer();

    expect(configured.isRegistered(Symbol.for('SimulationTypeRegistry'))).toBe(
      true
    );
    const registry = resolve(Tokens.SimulationTypeRegistry);
    expect(registry.getTypeNames()).toEqual(['debate', 'decision']);
    expect(resolve(Tokens.SimulationTypeRegistry)).toBe(registry);
  });

  it.each([
    {
      type: 'debate',
      spyOnRegistration: () =>
        vi.spyOn(debateRegistration, 'registerDebateSimulationType'),
    },
    {
      type: 'decision',
      spyOnRegistration: () =>
        vi.spyOn(decisionRegistration, 'registerDecisionSimulationType'),
    },
  ])(
    'logs the $type registration error and stops startup',
    ({ type, spyOnRegistration }) => {
      expect(container.isRegistered(Tokens.Logger.symbol)).toBe(false);

      const error = new ConflictError(`Duplicate ${type} type`);
      spyOnRegistration().mockReturnValueOnce(err(error));
      const log = vi.spyOn(console, 'error').mockImplementation(() => {});

      expect(configureContainer).toThrow(error);
      expect(log).toHaveBeenCalledWith(expect.stringContaining(error.message));
      expect(container.isRegistered(Symbol.for('SimulationTypeRegistry'))).toBe(
        false
      );
    }
  );
});

describe('Command/Query Handler Contracts', () => {
  let commandBus: ICommandBus;
  let queryBus: IQueryBus;

  beforeEach(async () => {
    // Clean up any existing .townhall directory
    try {
      const fs = await import('node:fs/promises');
      await fs.rm('.townhall', { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }

    container.clearInstances();
    configureContainer();
    commandBus = resolve(Tokens.CommandBus);
    queryBus = resolve(Tokens.QueryBus);
  });

  afterEach(async () => {
    // Clean up after each test to ensure isolation
    try {
      const fs = await import('node:fs/promises');
      await fs.rm('.townhall', { recursive: true, force: true });
    } catch {
      // Ignore errors if directory doesn't exist
    }
  });

  describe('Decision routes', () => {
    it('creates a decision through the command bus and reads it through the query bus', async () => {
      const topic = 'Choose a pilot project';
      expectOk(await commandBus.execute({ topic }, 'CreateDecisionCommand'));
      expect(
        expectOk(await queryBus.execute({}, 'GetDecisionQuery'))
      ).toMatchObject({ topic });
      const catalog = resolve(Tokens.SimulationCatalog);
      expect(expectOk(await catalog.getActiveSummary())).toMatchObject({
        topic,
        type: 'decision',
      });
    });

    it.each([
      'SubmitProposalCommand',
      'SubmitEvaluationCommand',
      'RaiseObjectionCommand',
      'ResolveObjectionCommand',
      'CastApprovalVoteCommand',
      'FinalizeDecisionCommand',
    ])('checks for the agent through %s', async (route) => {
      const agentId = expectOk(
        AgentIdGenerator.fromString('f05482e4-324d-4b50-8be3-a49f870cd968')
      );
      const result = await commandBus.execute(
        {
          agentId,
          title: 'Pilot',
          textContent: 'Run a pilot',
          proposalRef: 'abc123',
          proposalRefs: ['abc123'],
          objectionRef: 'abc123',
          sentiment: EvaluationSentiment.SUPPORTIVE,
          severity: ObjectionSeverity.BLOCKING,
          note: 'Check costs',
        },
        route
      );
      expect(expectErr(result)).toBeInstanceOf(NotFoundError);
    });

    it.each([
      'GetDecisionLogQuery',
      'ListProposalsQuery',
      'GetProposalEvaluationsQuery',
      'GetVotingStatusQuery',
    ])('checks for an active decision through %s', async (route) => {
      expect(expectErr(await queryBus.execute({}, route))).toBeInstanceOf(
        NotFoundError
      );
    });

    it('returns the result specific to each decision query route', async () => {
      const agentId = expectOk(
        AgentIdGenerator.fromString('f05482e4-324d-4b50-8be3-a49f870cd968')
      );
      const topic = 'Choose a pilot project';
      const title = 'Plant trees';
      await mkdir('.townhall/agents', { recursive: true });
      await writeFile(
        `.townhall/agents/${agentId}.md`,
        `---\nid: ${agentId}\nname: Test agent\ntype: human\ncapabilities: [analysis]\n---\nTest participant.`
      );
      expectOk(
        await commandBus.execute(
          { topic, minProposalsBeforeVoting: 1 },
          'CreateDecisionCommand'
        )
      );
      const { proposalId } = expectOk(
        await commandBus.execute<unknown, { proposalId: string }>(
          { agentId, title, textContent: 'Use native trees.' },
          'SubmitProposalCommand'
        )
      );
      expectOk(
        await commandBus.execute(
          {
            agentId,
            proposalRef: proposalId,
            sentiment: EvaluationSentiment.SUPPORTIVE,
            textContent: 'This adds shade.',
          },
          'SubmitEvaluationCommand'
        )
      );

      expect(
        expectOk(await queryBus.execute({}, 'GetDecisionLogQuery'))
      ).toMatchObject({ topic });
      expect(
        expectOk(await queryBus.execute({}, 'ListProposalsQuery'))
      ).toMatchObject([{ id: proposalId, title }]);
      expect(
        expectOk(
          await queryBus.execute(
            { proposalRef: proposalId },
            'GetProposalEvaluationsQuery'
          )
        )
      ).toMatchObject([
        {
          targetProposalId: proposalId,
          sentiment: EvaluationSentiment.SUPPORTIVE,
        },
      ]);
      expect(
        expectOk(await queryBus.execute({}, 'GetVotingStatusQuery'))
      ).toMatchObject({ totalVotes: 0, participantCount: 1 });
    });
  });

  describe('InitializeDebateCommand', () => {
    it('should return debate details on success', async () => {
      const command: InitializeDebateCommand = {
        topic: 'Test debate topic',
      };

      const result = await commandBus.execute(
        command,
        'InitializeDebateCommand'
      );

      // Debug output
      if (result.isErr()) {
        console.error('InitializeDebateCommand failed:', result.error);
      }

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        const value = result.value as InitializeDebateResult;
        expect(value).toHaveProperty('simulationId');
        expect(value).toHaveProperty('topic');
        expect(value).toHaveProperty('createdAt');
        expect(value.topic).toBe('Test debate topic');
      }
    });

    it('should allow multiple simulations with auto-checkout', async () => {
      // Start first debate
      const firstResult = await commandBus.execute(
        { topic: 'First debate' },
        'InitializeDebateCommand'
      );

      // Ensure first debate was created successfully
      expect(firstResult.isOk()).toBe(true);

      // Start second debate (should succeed and auto-checkout)
      const secondResult = await commandBus.execute(
        { topic: 'Second debate' },
        'InitializeDebateCommand'
      );

      expect(secondResult.isOk()).toBe(true);
      if (secondResult.isOk()) {
        const value = secondResult.value as InitializeDebateResult;
        expect(value.topic).toBe('Second debate');
      }
    });
  });

  describe('CreateArgumentCommand', () => {
    beforeEach(async () => {
      // Ensure agent file exists for this test suite
      const fs = await import('node:fs/promises');
      const path = await import('node:path');

      // Ensure .townhall/agents directory exists
      await fs.mkdir('.townhall/agents', { recursive: true });

      // Create a test agent file
      const agentId = 'f05482e4-324d-4b50-8be3-a49f870cd968';
      const agentContent = `---
id: ${agentId}
name: Test Agent
type: llm
capabilities: [debate, reasoning, analysis]
---

# Test Agent

A test agent for contract testing.`;

      await fs.writeFile(
        path.join('.townhall', 'agents', `${agentId}.md`),
        agentContent,
        'utf8'
      );
    });

    it('should return argument details on success', async () => {
      const agentId = 'f05482e4-324d-4b50-8be3-a49f870cd968' as AgentId;

      // Initialize debate first
      await commandBus.execute(
        { topic: 'Test debate' },
        'InitializeDebateCommand'
      );

      const command: CreateArgumentCommand = {
        agentId,
        type: ArgumentType.DEDUCTIVE,
        content: {
          text: 'Test argument',
          structure: {
            premises: ['Premise 1', 'Premise 2'],
            conclusion: 'Conclusion',
          },
        },
      };

      const result = await commandBus.execute(command, 'CreateArgumentCommand');

      // Debug output to see the actual error
      if (result.isErr()) {
        console.error('CreateArgumentCommand failed:', result.error);
      }

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value).toHaveProperty('argumentId');
        expect(result.value).toHaveProperty('shortHash');
        expect(result.value).toHaveProperty('sequenceNumber');
        expect(result.value).toHaveProperty('timestamp');
      }
    });

    it('should require active debate', async () => {
      const command: CreateArgumentCommand = {
        agentId: 'f05482e4-324d-4b50-8be3-a49f870cd968' as AgentId,
        type: ArgumentType.DEDUCTIVE,
        content: {
          text: 'Test argument',
          structure: {
            premises: ['Premise 1', 'Premise 2'],
            conclusion: 'Conclusion',
          },
        },
      };

      const result = await commandBus.execute(command, 'CreateArgumentCommand');

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('No active debate found');
      }
    });
  });

  describe('GetDebateHistoryQuery', () => {
    it('starts on a debate-only store and reads both debate formats', async () => {
      const storage = resolve(Tokens.ObjectStorage);
      const legacyId = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      const currentId = expectOk(
        SimulationIdGenerator.fromHash('b'.repeat(64))
      );
      const legacy = {
        id: legacyId,
        topic: 'Choose a park design',
        createdAt: '2024-01-15T10:00:00.000Z',
        status: 'active',
        participantIds: [],
        argumentIds: [],
        votesToClose: [],
      };
      expectOk(await storage.store('simulations', legacy));
      expectOk(
        await storage.store('simulations', {
          ...legacy,
          id: currentId,
          type: 'debate',
        })
      );

      container.reset();
      configureContainer();
      const startedQueryBus = resolve(Tokens.QueryBus);

      for (const simulationId of [legacyId, currentId]) {
        const result = await startedQueryBus.execute(
          { simulationId },
          'GetDebateHistoryQuery'
        );
        expect(expectOk(result)).toMatchObject({
          simulationId,
          topic: legacy.topic,
        });
      }
    });

    it('should return debate history', async () => {
      // Create a debate first
      await commandBus.execute(
        { topic: 'Test debate for history' },
        'InitializeDebateCommand'
      );

      const query: GetDebateHistoryQuery = {
        includeRelationships: false,
      };

      const result = await queryBus.execute(query, 'GetDebateHistoryQuery');

      // Debug output
      if (result.isErr()) {
        console.error('GetDebateHistoryQuery failed:', result.error);
      }

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        const value = result.value as DebateHistoryResult;
        expect(value).toHaveProperty('simulationId');
        expect(value).toHaveProperty('topic');
        expect(value).toHaveProperty('status');
        expect(value).toHaveProperty('arguments');
        expect(value).toHaveProperty('participantCount');
        expect(value).toHaveProperty('argumentCount');
        expect(Array.isArray(value.arguments)).toBe(true);
      }
    });

    it('should handle empty debate gracefully', async () => {
      const query: GetDebateHistoryQuery = {};

      const result = await queryBus.execute(query, 'GetDebateHistoryQuery');

      // Debug output
      if (result.isErr()) {
        console.error('GetDebateHistoryQuery (empty) failed:', result.error);
      }

      // Should succeed even with no active debate
      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        const value = result.value as DebateHistoryResult;
        expect(value.arguments).toEqual([]);
      }
    });
  });
});

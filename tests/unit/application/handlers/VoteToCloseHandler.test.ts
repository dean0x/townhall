/**
 * Tests for VoteToCloseHandler
 * Following TDD approach
 */

import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { VoteToCloseCommand } from '../../../../src/application/commands/VoteToCloseCommand';
import { VoteToCloseHandler } from '../../../../src/application/handlers/VoteToCloseHandler';
import { Agent } from '../../../../src/core/entities/Agent';
import type { IAgentRepository } from '../../../../src/core/repositories/IAgentRepository';
import type { ICryptoService } from '../../../../src/core/services/ICryptoService';
import type { ITimestampService } from '../../../../src/core/services/ITimestampService';
import { AgentIdGenerator } from '../../../../src/core/value-objects/AgentId';
import { TimestampGenerator } from '../../../../src/core/value-objects/Timestamp';
import {
  ConflictError,
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import {
  DebateSimulation,
  VoteCalculator,
} from '../../../../src/simulations/debate';
import type { IDebateRepository } from '../../../../src/simulations/debate/repositories';
import { expectDefined } from '../../../helpers/expect-defined';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe('VoteToCloseHandler', () => {
  let handler: VoteToCloseHandler;
  let mockSimulationRepo: IDebateRepository;
  let mockAgentRepo: IAgentRepository;
  let voteCalculator: VoteCalculator;
  let mockTimestampService: ITimestampService;
  let cryptoService: ICryptoService;

  beforeEach(() => {
    cryptoService = new MockCryptoService();

    mockSimulationRepo = {
      save: vi.fn(),
      findById: vi.fn(),
      getActive: vi.fn(),
      setActive: vi.fn(),
      switchActive: vi.fn(),
      hasActive: vi.fn(),
      clearActive: vi.fn<IDebateRepository['clearActive']>(),
      listAll: vi.fn(),
      exists: vi.fn(),
      delete: vi.fn(),
    };

    mockAgentRepo = {
      save: vi.fn(),
      findById: vi.fn(),
      list: vi.fn(),
      exists: vi.fn(),
      delete: vi.fn(),
      loadFromFile: vi.fn(),
      refreshCache: vi.fn(),
    };

    voteCalculator = new VoteCalculator();

    mockTimestampService = {
      now: vi.fn().mockReturnValue(TimestampGenerator.now()),
    };

    handler = new VoteToCloseHandler(
      mockSimulationRepo,
      mockAgentRepo,
      voteCalculator,
      mockTimestampService
    );
  });

  describe('Successful voting', () => {
    it('should accept vote without reaching threshold', async () => {
      const agentId1 = AgentIdGenerator.generate(cryptoService);
      const agentId2 = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      // Add 2 participants
      simulation = simulation.addParticipant(agentId1).addParticipant(agentId2);

      const agent = Agent.create({
        id: agentId1,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId: agentId1,
        vote: true,
        reason: 'All points addressed',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(undefined));

      const result = await handler.handle(command);

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value.voteAccepted).toBe(true);
        expect(result.value.totalVotes).toBe(1);
        expect(result.value.votesNeeded).toBe(2);
        expect(result.value.debateClosed).toBe(false); // Not unanimous yet
      }
      expect(mockSimulationRepo.save).toHaveBeenCalled();
    });

    it('should accept vote and close debate when threshold reached', async () => {
      const agentId1 = AgentIdGenerator.generate(cryptoService);
      const agentId2 = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      // Add 2 participants
      simulation = simulation.addParticipant(agentId1).addParticipant(agentId2);

      // Agent 1 already voted
      simulation = simulation.recordCloseVote(
        agentId1,
        true,
        'Ready',
        TimestampGenerator.now()
      );

      // Transition to voting
      simulation = simulation.transitionTo('voting');

      const agent = Agent.create({
        id: agentId2,
        name: 'Test Agent 2',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent2.md',
      });

      const command: VoteToCloseCommand = {
        agentId: agentId2,
        vote: true,
        reason: 'Consensus reached',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockSimulationRepo.clearActive).mockResolvedValue(
        ok(undefined)
      );
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(undefined));

      const result = await handler.handle(command);

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value.voteAccepted).toBe(true);
        expect(result.value.debateClosed).toBe(true); // Unanimous!
        expect(result.value.reason).toBeDefined();
        expect(result.value.reason).toContain('Debate closed with consensus');
      }
      expect(mockSimulationRepo.clearActive).toHaveBeenCalledWith(
        simulation.id
      );
      expect(mockSimulationRepo.save).toHaveBeenCalled();
    });

    it('should transition from active to voting on first vote', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      simulation = simulation.addParticipant(agentId);

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockSimulationRepo.clearActive).mockResolvedValue(
        ok(undefined)
      ); // Single participant reaches consensus
      vi.mocked(mockSimulationRepo.save).mockImplementation(async (sim) =>
        ok(sim.id)
      );

      await handler.handle(command);

      // Verify simulation was transitioned to closed (single participant = unanimous)
      const savedSimulation = expectDefined(
        vi.mocked(mockSimulationRepo.save).mock.lastCall?.[0]
      );
      expect(savedSimulation.status).toBe('closed');
    });
  });

  describe('Validation errors', () => {
    it.each([
      {
        lookupError: new NotFoundError('Simulation', 'active'),
        errorType: ConflictError,
        message: 'No active debate to vote on',
      },
      {
        lookupError: new SimulationTypeMismatchError('debate', 'decision'),
        errorType: SimulationTypeMismatchError,
        message: 'Active simulation is a decision. Run checkout.',
      },
      {
        lookupError: new StorageError('Cannot read HEAD', 'getActive'),
        errorType: StorageError,
        message: 'Cannot read HEAD',
      },
    ])(
      'returns $message when the active debate lookup fails',
      async ({ lookupError, errorType, message }) => {
        const agentId = AgentIdGenerator.generate(cryptoService);

        const command: VoteToCloseCommand = {
          agentId,
          vote: true,
        };

        vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
          err(lookupError)
        );

        const error = expectErr(await handler.handle(command));

        expect(error).toBeInstanceOf(errorType);
        expect(error.message).toBe(message);
        if (lookupError instanceof StorageError) {
          expect(error).toBe(lookupError);
        }
      }
    );

    it('should fail when agent does not exist', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const command: VoteToCloseCommand = {
        agentId,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(
        err(new NotFoundError('Agent', agentId))
      );

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(NotFoundError);
        expect(result.error.message).toContain('Agent');
      }
    });

    it('should fail when debate is closed', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );
      // Transition to closed
      simulation = simulation.transitionTo('closed');

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('Cannot vote on closed debate');
      }
    });

    it('should fail when agent is not a participant', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const otherAgentId = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      // Add different agent as participant
      simulation = simulation.addParticipant(otherAgentId);

      const agent = Agent.create({
        id: agentId,
        name: 'Non-Participant Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('Only participants can vote');
      }
    });

    it('should fail when agent has already voted', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      simulation = simulation.addParticipant(agentId);
      // Agent already voted
      simulation = simulation.recordCloseVote(
        agentId,
        true,
        'Already voted',
        TimestampGenerator.now()
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('already voted');
      }
    });
  });

  describe('Repository error handling', () => {
    it.each([false, true])('keeps HEAD on save error (%s)', async (vote) => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      simulation = simulation.addParticipant(agentId).transitionTo('voting');

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const command: VoteToCloseCommand = {
        agentId,
        vote,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockSimulationRepo.clearActive).mockResolvedValue(
        ok(undefined)
      );
      const saveError = new StorageError('Storage failed', 'write');
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(err(saveError));

      const result = await handler.handle(command);

      expect(expectErr(result)).toBe(saveError);
      expect(mockSimulationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: vote ? 'closed' : 'voting' })
      );
      expect(mockSimulationRepo.clearActive).not.toHaveBeenCalled();
    });

    it('returns the saved close and warning if clearActive fails', async () => {
      const agentId1 = AgentIdGenerator.generate(cryptoService);
      const agentId2 = AgentIdGenerator.generate(cryptoService);

      let simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      simulation = simulation.addParticipant(agentId1).addParticipant(agentId2);
      simulation = simulation.recordCloseVote(
        agentId1,
        true,
        'Ready',
        TimestampGenerator.now()
      );
      simulation = simulation.transitionTo('voting');

      const agent = Agent.create({
        id: agentId2,
        name: 'Test Agent 2',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent2.md',
      });

      const command: VoteToCloseCommand = {
        agentId: agentId2,
        vote: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(simulation.id));
      const clearError = new StorageError('Failed to clear active', 'write');
      const clear = vi.mocked(mockSimulationRepo.clearActive);
      clear
        .mockResolvedValueOnce(err(clearError))
        .mockRejectedValueOnce(clearError);

      const result = expectOk(await handler.handle(command));

      expect(result).toMatchObject({
        voteAccepted: true,
        debateClosed: true,
        warning: 'Debate saved, but the active reference could not be cleared',
      });
      expect(mockSimulationRepo.save).toHaveBeenCalledWith(
        expect.objectContaining({ status: 'closed' })
      );
      expect(clear).toHaveBeenCalledWith(simulation.id);
      expect(mockSimulationRepo.save).toHaveBeenCalledBefore(clear);
      expect(expectOk(await handler.handle(command))).toEqual(result);
    });
  });
});

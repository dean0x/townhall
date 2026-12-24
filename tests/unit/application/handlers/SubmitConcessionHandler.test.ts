/**
 * Tests for SubmitConcessionHandler
 * Following TDD approach
 */

import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { SubmitConcessionCommand } from '../../../../src/application/commands/SubmitConcessionCommand';
import { SubmitConcessionHandler } from '../../../../src/application/handlers/SubmitConcessionHandler';
import { Agent } from '../../../../src/core/entities/Agent';
import type { IAgentRepository } from '../../../../src/core/repositories/IAgentRepository';
import type { ICryptoService } from '../../../../src/core/services/ICryptoService';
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
  Argument,
  DebateSimulation,
  RelationshipBuilder,
} from '../../../../src/simulations/debate';
import type {
  IArgumentRepository,
  IDebateRepository,
} from '../../../../src/simulations/debate/repositories';
import { fixtureArgumentId } from '../../../helpers/fixture-ids';
import { MockCryptoService } from '../../../helpers/MockCryptoService';
import { expectErr, expectOk } from '../../../helpers/result-assertions';

describe('SubmitConcessionHandler', () => {
  let handler: SubmitConcessionHandler;
  let mockArgumentRepo: IArgumentRepository;
  let mockSimulationRepo: IDebateRepository;
  let mockAgentRepo: IAgentRepository;
  let cryptoService: ICryptoService;

  beforeEach(() => {
    cryptoService = new MockCryptoService();

    mockArgumentRepo = {
      save: vi.fn(),
      saveConcession: vi.fn(),
      findById: vi.fn(),
      findBySimulation: vi.fn(),
      exists: vi.fn(),
      delete: vi.fn(),
      list: vi.fn(),
    };

    mockSimulationRepo = {
      save: vi.fn(),
      findById: vi.fn(),
      getActive: vi.fn(),
      setActive: vi.fn(),
      switchActive: vi.fn(),
      hasActive: vi.fn(),
      clearActive: vi.fn(),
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

    handler = new SubmitConcessionHandler(
      mockArgumentRepo,
      mockSimulationRepo,
      mockAgentRepo,
      cryptoService,
      new RelationshipBuilder()
    );
  });

  describe('Successful concession submission', () => {
    it('should submit full concession successfully', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument text here.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'I fully accept the validity of this argument.',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockArgumentRepo.saveConcession).mockResolvedValue(
        ok(undefined)
      );
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(undefined));

      const result = await handler.handle(command);

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value.concessionId).toBeDefined();
        expect(result.value.targetId).toBe(targetArgument.id);
        expect(result.value.reason).toBe('full');
        expect(result.value.createdAt).toBeDefined();
      }
      expect(mockArgumentRepo.saveConcession).toHaveBeenCalled();
      expect(mockSimulationRepo.save).toHaveBeenCalled();
    });

    it('should submit partial concession successfully', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'partial',
        explanation: 'I agree with some aspects of this argument, but not all.',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockArgumentRepo.saveConcession).mockResolvedValue(
        ok(undefined)
      );
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(undefined));

      const result = await handler.handle(command);

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value.reason).toBe('partial');
      }
    });

    it('should submit conditional concession successfully', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'conditional',
        explanation: 'I accept this argument under specific conditions.',
        conditions: 'Only if additional evidence is provided for premise P1',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockArgumentRepo.saveConcession).mockResolvedValue(
        ok(undefined)
      );
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(ok(undefined));

      const result = await handler.handle(command);

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value.reason).toBe('conditional');
      }
    });
  });

  describe('Validation errors', () => {
    it.each([
      {
        lookupError: new NotFoundError('Simulation', 'active'),
        errorType: ConflictError,
        message: 'No active debate to submit concession to',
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
        const targetArgumentId = fixtureArgumentId('target-arg-id');

        const command: SubmitConcessionCommand = {
          agentId,
          targetArgumentId,
          concessionType: 'full',
          explanation: 'Concession text',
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

    it('should fail when target argument not found', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetArgumentId = fixtureArgumentId('non-existent-arg');

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        err(new NotFoundError('Argument', targetArgumentId))
      );

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(NotFoundError);
        expect(result.error.message).toContain('Target argument');
      }
    });

    it('should fail when agent does not exist', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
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

    it('should fail when debate is not active', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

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

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain(
          'Cannot submit concession to closed debate'
        );
      }
    });

    it('should fail when agent tries to concede to own argument', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      // Target argument from same agent
      const targetArgument = expectOk(
        Argument.create(
          {
            agentId, // Same agent!
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain(
          'Cannot concede to your own argument'
        );
      }
    });
  });

  describe('Repository error handling', () => {
    it('should handle argument save failure', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockArgumentRepo.saveConcession).mockResolvedValue(
        err(new StorageError('Storage failed', 'write'))
      );

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
    });

    it('should handle simulation update failure', async () => {
      const agentId = AgentIdGenerator.generate(cryptoService);
      const targetAgentId = AgentIdGenerator.generate(cryptoService);

      const simulation = expectOk(
        DebateSimulation.create({
          topic: 'Test Topic',
          createdAt: TimestampGenerator.now(),
          cryptoService,
        })
      );

      const agent = Agent.create({
        id: agentId,
        name: 'Test Agent',
        type: 'llm',
        capabilities: ['debate'],
        description: 'Test',
        filePath: '/test/agent.md',
      });

      const targetArgument = expectOk(
        Argument.create(
          {
            agentId: targetAgentId,
            type: 'deductive',
            content: {
              text: 'Original argument.',
              structure: {
                premises: ['P1', 'P2'],
                conclusion: 'C',
              },
            },
            simulationId: simulation.id,
            timestamp: TimestampGenerator.now(),
            sequenceNumber: 1,
          },
          cryptoService
        )
      );

      const command: SubmitConcessionCommand = {
        agentId,
        targetArgumentId: targetArgument.id,
        concessionType: 'full',
        explanation: 'Concession text',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(ok(simulation));
      vi.mocked(mockArgumentRepo.findById).mockResolvedValue(
        ok(targetArgument)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(agent));
      vi.mocked(mockArgumentRepo.saveConcession).mockResolvedValue(
        ok(undefined)
      );
      vi.mocked(mockSimulationRepo.save).mockResolvedValue(
        err(new StorageError('Storage failed', 'write'))
      );

      const result = await handler.handle(command);

      expect(result.isErr()).toBe(true);
    });
  });
});

/**
 * Tests for GetDebateHistoryHandler
 * Validates debate history querying with filtering and relationships
 */

import 'reflect-metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { GetDebateHistoryHandler } from '../../../../src/application/handlers/GetDebateHistoryHandler';
import type { GetDebateHistoryQuery } from '../../../../src/application/queries/GetDebateHistoryQuery';
import type { Agent } from '../../../../src/core/entities/Agent';
import type { IAgentRepository } from '../../../../src/core/repositories/IAgentRepository';
import {
  NotFoundError,
  SimulationTypeMismatchError,
  StorageError,
} from '../../../../src/shared/errors';
import { err, ok } from '../../../../src/shared/result';
import {
  type Argument,
  type DebateSimulation,
  Rebuttal,
  RelationshipBuilder,
} from '../../../../src/simulations/debate';
import type {
  IArgumentRepository,
  IDebateRepository,
} from '../../../../src/simulations/debate/repositories';
import { callWithUncheckedArgs } from '../../../helpers/call-with-unchecked-args';
import { expectDefined } from '../../../helpers/expect-defined';
import { fixtureSimulationId } from '../../../helpers/fixture-ids';

describe('GetDebateHistoryHandler', () => {
  let handler: GetDebateHistoryHandler;
  let mockSimulationRepo: IDebateRepository;
  let mockArgumentRepo: IArgumentRepository;
  let mockAgentRepo: IAgentRepository;

  beforeEach(() => {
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

    mockArgumentRepo = {
      save: vi.fn(),
      findById: vi.fn(),
      findBySimulation: vi.fn(),
      findByAgent: vi.fn(),
      findReferencingArguments: vi.fn(),
      exists: vi.fn(),
      expandShortHash: vi.fn(),
    };

    mockAgentRepo = {
      findById: vi.fn(),
      findByName: vi.fn(),
      listAll: vi.fn(),
      exists: vi.fn(),
      refresh: vi.fn(),
    };

    const mockRelationshipBuilder = Object.assign(new RelationshipBuilder(), {
      buildChain: vi.fn<RelationshipBuilder['buildChain']>(),
    });

    handler = new GetDebateHistoryHandler(
      mockSimulationRepo,
      mockArgumentRepo,
      mockAgentRepo,
      mockRelationshipBuilder
    );
  });

  describe('successful query with active simulation', () => {
    it('should return debate history for active simulation', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test Debate',
        status: 'ACTIVE',
        getParticipantCount: () => 2,
        getArgumentCount: () => 1,
      } as DebateSimulation;

      const mockArgument = {
        id: 'arg-abc',
        agentId: 'agent-1',
        type: 'DEDUCTIVE',
        content: { text: 'Test argument content' },
        timestamp: '2025-01-01T00:00:00.000Z',
        metadata: { sequenceNumber: 1, shortHash: 'arg-abc' },
      } as Argument;

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok([mockArgument])
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.simulationId).toBe('sim-123');
      expect(history.topic).toBe('Test Debate');
      expect(history.status).toBe('ACTIVE');
      expect(history.arguments).toHaveLength(1);
      expect(history.arguments[0].agentName).toBe('Alice');
      expect(history.arguments[0].preview).toBe('Test argument content');
      expect(history.participantCount).toBe(2);
      expect(history.argumentCount).toBe(1);
    });

    it('should return debate history for specific simulation by ID', async () => {
      const mockSimulation = {
        id: 'sim-456',
        topic: 'Specific Debate',
        status: 'CLOSED',
        getParticipantCount: () => 3,
        getArgumentCount: () => 5,
      } as DebateSimulation;

      const query: GetDebateHistoryQuery = {
        simulationId: fixtureSimulationId('sim-456'),
      };

      vi.mocked(mockSimulationRepo.findById).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(ok([]));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.simulationId).toBe('sim-456');
      expect(history.topic).toBe('Specific Debate');
      expect(history.status).toBe('CLOSED');
      expect(mockSimulationRepo.findById).toHaveBeenCalledWith('sim-456');
    });
  });

  describe('no active simulation', () => {
    it('should return empty result when no active simulation exists', async () => {
      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        err(new NotFoundError('Simulation', 'active'))
      );

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.simulationId).toBe('');
      expect(history.topic).toBe('No active debate');
      expect(history.status).toBe('inactive');
      expect(history.arguments).toHaveLength(0);
      expect(history.participantCount).toBe(0);
      expect(history.argumentCount).toBe(0);
    });
  });

  describe('error handling', () => {
    it.each([
      {
        error: new SimulationTypeMismatchError('debate', 'decision'),
        message: 'Active simulation is a decision. Run checkout.',
      },
      {
        error: new StorageError('Cannot read HEAD', 'getActive'),
        message: 'Cannot read HEAD',
      },
    ])(
      'returns $message when the active debate lookup fails',
      async ({ error, message }) => {
        vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(err(error));

        const result = await handler.handle({});

        expect(result).toHaveProperty('error', error);
        expect(result).toHaveProperty('error.message', message);
      }
    );

    it('should handle simulation not found error', async () => {
      const query: GetDebateHistoryQuery = {
        simulationId: fixtureSimulationId('nonexistent'),
      };

      const notFoundError = new NotFoundError('Simulation not found');
      vi.mocked(mockSimulationRepo.findById).mockResolvedValue(
        err(notFoundError)
      );

      const result = await handler.handle(query);

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr()).toBe(notFoundError);
    });

    it('should handle argument repository error', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 0,
        getArgumentCount: () => 0,
      } as DebateSimulation;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        err(new StorageError('Failed to read arguments', 'read'))
      );

      const result = await handler.handle(query);

      expect(result.isErr()).toBe(true);
      expect(result._unsafeUnwrapErr().message).toContain(
        'Failed to read arguments'
      );
    });
  });

  describe('filtering', () => {
    it('should filter arguments by agent', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 2,
        getArgumentCount: () => 3,
      } as DebateSimulation;

      const mockArguments = [
        {
          id: 'arg-1',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'Argument from agent 1' },
          timestamp: '2025-01-01T00:00:00.000Z',
          metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
        } as Argument,
        {
          id: 'arg-2',
          agentId: 'agent-2',
          type: 'INDUCTIVE',
          content: { text: 'Argument from agent 2' },
          timestamp: '2025-01-01T00:01:00.000Z',
          metadata: { sequenceNumber: 2, shortHash: 'arg-2' },
        } as Argument,
      ];

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query = {
        agentFilter: 'agent-1',
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok(mockArguments)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await callWithUncheckedArgs(handler.handle, handler, [
        query,
      ]);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments).toHaveLength(1);
      expect(history.arguments[0].id).toBe('arg-1');
    });

    it.each([
      {
        name: 'filters arguments by type',
        typeFilter: 'DEDUCTIVE',
        expectedTypes: ['DEDUCTIVE'],
      },
      {
        name: 'returns all arguments for an empty type filter',
        typeFilter: '',
        expectedTypes: ['DEDUCTIVE', 'INDUCTIVE'],
      },
    ])('$name', async ({ typeFilter, expectedTypes }) => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 2,
      } as DebateSimulation;

      const mockArguments = [
        {
          id: 'arg-1',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'Deductive argument' },
          timestamp: '2025-01-01T00:00:00.000Z',
          metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
        } as Argument,
        {
          id: 'arg-2',
          agentId: 'agent-1',
          type: 'INDUCTIVE',
          content: { text: 'Inductive argument' },
          timestamp: '2025-01-01T00:01:00.000Z',
          metadata: { sequenceNumber: 2, shortHash: 'arg-2' },
        } as Argument,
      ];

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const rawTypeFilter: unknown = typeFilter;
      const query: GetDebateHistoryQuery = {
        typeFilter: rawTypeFilter as NonNullable<
          GetDebateHistoryQuery['typeFilter']
        >,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok(mockArguments)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments.map((argument) => argument.type)).toEqual(
        expectedTypes
      );
    });

    it('should apply limit to results', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 5,
      } as DebateSimulation;

      const mockArguments = Array.from(
        { length: 5 },
        (_, i) =>
          ({
            id: `arg-${i}`,
            agentId: 'agent-1',
            type: 'DEDUCTIVE',
            content: { text: `Argument ${i}` },
            timestamp: `2025-01-01T00:0${i}:00.000Z`,
            metadata: { sequenceNumber: i + 1, shortHash: `arg-${i}` },
          }) as Argument
      );

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {
        limit: 2,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok(mockArguments)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments).toHaveLength(2);
    });
  });

  describe('argument summary building', () => {
    it('should truncate long argument previews', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 1,
      } as DebateSimulation;

      const longText = 'A'.repeat(150);
      const mockArgument = {
        id: 'arg-1',
        agentId: 'agent-1',
        type: 'DEDUCTIVE',
        content: { text: longText },
        timestamp: '2025-01-01T00:00:00.000Z',
        metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
      } as Argument;

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok([mockArgument])
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments[0].preview).toHaveLength(103); // 100 chars + '...'
      expect(history.arguments[0].preview.endsWith('...')).toBe(true);
    });

    it('should handle unknown agents gracefully', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 1,
      } as DebateSimulation;

      const mockArgument = {
        id: 'arg-1',
        agentId: 'nonexistent-agent',
        type: 'DEDUCTIVE',
        content: { text: 'Test' },
        timestamp: '2025-01-01T00:00:00.000Z',
        metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
      } as Argument;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok([mockArgument])
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(
        err(new NotFoundError('Agent not found'))
      );

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments[0].agentName).toBe('Unknown Agent');
    });

    it('should batch agent lookups for efficiency', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 2,
        getArgumentCount: () => 4,
      } as DebateSimulation;

      const mockArguments = [
        {
          id: 'arg-1',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'First' },
          timestamp: '2025-01-01T00:00:00.000Z',
          metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
        } as Argument,
        {
          id: 'arg-2',
          agentId: 'agent-2',
          type: 'INDUCTIVE',
          content: { text: 'Second' },
          timestamp: '2025-01-01T00:01:00.000Z',
          metadata: { sequenceNumber: 2, shortHash: 'arg-2' },
        } as Argument,
        {
          id: 'arg-3',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'Third' },
          timestamp: '2025-01-01T00:02:00.000Z',
          metadata: { sequenceNumber: 3, shortHash: 'arg-3' },
        } as Argument,
      ];

      const mockAgent1 = { id: 'agent-1', name: 'Alice' } as Agent;
      const mockAgent2 = { id: 'agent-2', name: 'Bob' } as Agent;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok(mockArguments)
      );
      vi.mocked(mockAgentRepo.findById)
        .mockResolvedValueOnce(ok(mockAgent1))
        .mockResolvedValueOnce(ok(mockAgent2));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      // Should only call findById twice (for 2 unique agents), not 3 times
      expect(mockAgentRepo.findById).toHaveBeenCalledTimes(2);
    });
  });

  describe('relationships', () => {
    it('should include relationships when requested', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 2,
        getArgumentCount: () => 2,
      } as DebateSimulation;

      const baseArgument = {
        id: 'arg-base',
        agentId: 'agent-1',
        type: 'DEDUCTIVE',
        content: { text: 'Base argument' },
        timestamp: '2025-01-01T00:00:00.000Z',
        metadata: { sequenceNumber: 1, shortHash: 'arg-base' },
      } as Argument;

      const mockRebuttal = Object.assign(Object.create(Rebuttal.prototype), {
        id: 'arg-rebut',
        agentId: 'agent-2',
        targetArgumentId: 'arg-base',
        type: 'REBUTTAL',
        content: { text: 'Rebuttal' },
        timestamp: '2025-01-01T00:01:00.000Z',
        metadata: { sequenceNumber: 2, shortHash: 'arg-rebut' },
      });

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {
        includeRelationships: true,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok([baseArgument, mockRebuttal])
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.relationships).toBeDefined();
      expect(history.relationships).toHaveLength(1);
      const relationship = expectDefined(
        expectDefined(history.relationships)[0]
      );
      expect(relationship.type).toBe('rebuts');
      expect(relationship.fromId).toBe('arg-rebut');
      expect(relationship.toId).toBe('arg-base');
    });

    it('should not include relationships when not requested', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 1,
      } as DebateSimulation;

      const mockArgument = {
        id: 'arg-1',
        agentId: 'agent-1',
        type: 'DEDUCTIVE',
        content: { text: 'Test' },
        timestamp: '2025-01-01T00:00:00.000Z',
        metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
      } as Argument;

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {
        includeRelationships: false,
      };

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok([mockArgument])
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.relationships).toBeUndefined();
    });
  });

  describe('sorting', () => {
    it('should sort arguments by sequence number', async () => {
      const mockSimulation = {
        id: 'sim-123',
        topic: 'Test',
        status: 'ACTIVE',
        getParticipantCount: () => 1,
        getArgumentCount: () => 3,
      } as DebateSimulation;

      const mockArguments = [
        {
          id: 'arg-3',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'Third' },
          timestamp: '2025-01-01T00:02:00.000Z',
          metadata: { sequenceNumber: 3, shortHash: 'arg-3' },
        } as Argument,
        {
          id: 'arg-1',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'First' },
          timestamp: '2025-01-01T00:00:00.000Z',
          metadata: { sequenceNumber: 1, shortHash: 'arg-1' },
        } as Argument,
        {
          id: 'arg-2',
          agentId: 'agent-1',
          type: 'DEDUCTIVE',
          content: { text: 'Second' },
          timestamp: '2025-01-01T00:01:00.000Z',
          metadata: { sequenceNumber: 2, shortHash: 'arg-2' },
        } as Argument,
      ];

      const mockAgent = {
        id: 'agent-1',
        name: 'Alice',
      } as Agent;

      const query: GetDebateHistoryQuery = {};

      vi.mocked(mockSimulationRepo.getActive).mockResolvedValue(
        ok(mockSimulation)
      );
      vi.mocked(mockArgumentRepo.findBySimulation).mockResolvedValue(
        ok(mockArguments)
      );
      vi.mocked(mockAgentRepo.findById).mockResolvedValue(ok(mockAgent));

      const result = await handler.handle(query);

      expect(result.isOk()).toBe(true);
      const history = result._unsafeUnwrap();
      expect(history.arguments[0].sequenceNumber).toBe(1);
      expect(history.arguments[1].sequenceNumber).toBe(2);
      expect(history.arguments[2].sequenceNumber).toBe(3);
    });
  });
});

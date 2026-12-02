/**
 * Tests for Argument entity
 * Following TDD approach - these tests will fail until entity is implemented
 */

import 'reflect-metadata';
import { describe, it, expect } from 'vitest';
import { NodeCryptoService } from '../../../../../src/infrastructure/crypto/NodeCryptoService';
import type { ArgumentStructure } from '../../../../../src/simulations/debate/entities/Argument';
import {
  Argument,
  ArgumentType,
  ArgumentIdGenerator,
} from '../../../../../src/simulations/debate';
import { AgentIdGenerator } from '../../../../../src/core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../../../src/core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../../../src/core/value-objects/Timestamp';
import { expectOk, expectErr } from '../../../../helpers/result-assertions';
import { MockCryptoService } from '../../../../helpers/MockCryptoService';

describe('Argument Entity', () => {
  const cryptoService = new MockCryptoService();
  const mockAgentId = AgentIdGenerator.generate(cryptoService);
  const mockSimulationId = expectOk(
    SimulationIdGenerator.fromTopicAndTimestamp(
      'test',
      '2025-01-26T10:00:00.000Z',
      cryptoService
    )
  );
  const mockTimestamp = TimestampGenerator.now();

  describe('Factory method', () => {
    it('assigns the fixed ID for a deductive argument', () => {
      const realCrypto = new NodeCryptoService();
      const argument = expectOk(
        Argument.create(
          {
            agentId: expectOk(
              AgentIdGenerator.fromString(
                '12345678-1234-4234-8234-123456789abc'
              )
            ),
            simulationId: expectOk(
              SimulationIdGenerator.fromHash('1'.repeat(64))
            ),
            timestamp: expectOk(
              TimestampGenerator.fromString('2025-01-26T10:00:00.000Z')
            ),
            type: ArgumentType.DEDUCTIVE,
            content: {
              text: 'The lamp is on.',
              structure: {
                premises: ['The lamp has power.', 'The switch is closed.'],
                conclusion: 'The lamp is on.',
              },
            },
          },
          realCrypto
        )
      );

      expect(argument.id).toBe(
        '8a96c939f45964c298a7422695a662e51d6edc3866825bd67a9019f8bba00fbf'
      );
    });

    it.each([
      {
        type: ArgumentType.DEDUCTIVE,
        structure: { conclusion: 'The lamp is on.' },
        message: 'Deductive arguments require at least 2 premises',
      },
      {
        type: ArgumentType.INDUCTIVE,
        structure: { generalization: 'The lamps use the same switch.' },
        message: 'Inductive arguments require at least 2 observations',
      },
      {
        type: ArgumentType.EMPIRICAL,
        structure: { claim: 'The lamp uses less power.' },
        message: 'Empirical arguments require at least one piece of evidence',
      },
    ])(
      'returns an error for $type when its array is absent',
      ({ type, structure, message }) => {
        const malformedStructure: unknown = structure;
        const result = Argument.create(
          {
            agentId: mockAgentId,
            type,
            content: {
              text: 'The lamp is on.',
              structure: malformedStructure as ArgumentStructure,
            },
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        );

        expect(expectErr(result).message).toBe(message);
      }
    );

    it('should create deductive argument with valid structure', () => {
      const content = {
        text: 'All humans are mortal. Socrates is human. Therefore, Socrates is mortal.',
        structure: {
          premises: ['All humans are mortal', 'Socrates is human'],
          conclusion: 'Socrates is mortal',
        },
      };

      const argument = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(argument).toBeDefined();
      expect(argument.agentId).toBe(mockAgentId);
      expect(argument.type).toBe(ArgumentType.DEDUCTIVE);
      expect(argument.content).toEqual(content);
      expect(argument.simulationId).toBe(mockSimulationId);
      expect(argument.timestamp).toBe(mockTimestamp);
      expect(argument.id).toBeDefined();
    });

    it('should create inductive argument with valid structure', () => {
      const content = {
        text: 'Swan 1 is white. Swan 2 is white. Therefore, all swans are white.',
        structure: {
          observations: ['Swan 1 is white', 'Swan 2 is white'],
          generalization: 'All swans are white',
          confidence: 0.8,
        },
      };

      const argument = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.INDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(argument).toBeDefined();
      expect(argument.type).toBe(ArgumentType.INDUCTIVE);
      expect(argument.content.structure).toHaveProperty('observations');
      expect(argument.content.structure).toHaveProperty('generalization');
    });

    it('should create empirical argument with valid structure', () => {
      const content = {
        text: 'Studies show 90% improvement with this method.',
        structure: {
          evidence: [
            {
              source: 'Study A',
              citation: 'Journal of Science, 2025',
              relevance: 'Direct measurement of improvement',
            },
          ],
          claim: 'This method is 90% effective',
          methodology: 'Randomized controlled trial',
        },
      };

      const argument = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.EMPIRICAL,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(argument).toBeDefined();
      expect(argument.type).toBe(ArgumentType.EMPIRICAL);
      expect(argument.content.structure).toHaveProperty('evidence');
      expect(argument.content.structure).toHaveProperty('claim');
    });

    it('should return error for invalid deductive structure', () => {
      const content = {
        text: 'Invalid deductive argument',
        structure: {
          premises: ['Only one premise'], // Should require at least 2
          conclusion: 'Invalid conclusion',
        },
      };

      const error = expectErr(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(error.message).toBe(
        'Deductive arguments require at least 2 premises'
      );
    });

    it('should generate consistent content-addressed ID', () => {
      const content = {
        text: 'Test argument',
        structure: {
          premises: ['Premise 1', 'Premise 2'],
          conclusion: 'Conclusion',
        },
      };

      const argument1 = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      const argument2 = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(argument1.id).toBe(argument2.id);
    });
  });

  describe('Immutability', () => {
    it('should create immutable argument', () => {
      const content = {
        text: 'Test argument',
        structure: {
          premises: ['Premise 1', 'Premise 2'],
          conclusion: 'Conclusion',
        },
      };

      const argument = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      // These should not be modifiable
      expect(() => {
        (argument as any).id = 'new-id';
      }).toThrow();

      expect(() => {
        (argument as any).agentId = 'new-agent';
      }).toThrow();
    });
  });

  describe('Metadata', () => {
    it('should include proper metadata', () => {
      const content = {
        text: 'Test argument',
        structure: {
          premises: ['Premise 1', 'Premise 2'],
          conclusion: 'Conclusion',
        },
      };

      const argument = expectOk(
        Argument.create(
          {
            agentId: mockAgentId,
            type: ArgumentType.DEDUCTIVE,
            content,
            simulationId: mockSimulationId,
            timestamp: mockTimestamp,
          },
          cryptoService
        )
      );

      expect(argument.metadata).toBeDefined();
      expect(argument.metadata.hash).toBe(argument.id);
      expect(argument.metadata.shortHash).toBe(argument.id.slice(0, 7));
      expect(typeof argument.metadata.sequenceNumber).toBe('number');
    });
  });
});

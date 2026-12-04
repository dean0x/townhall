/**
 * Unit tests for Zod storage schemas
 * Tests schema validation and parsing utilities
 */

import { describe, expect, it, vi } from 'vitest';
import { SimulationIdGenerator } from '../../../../src/core/value-objects/SimulationId';
import { FileSimulationRepository } from '../../../../src/infrastructure/storage/FileSimulationRepository';
import { ObjectStorage } from '../../../../src/infrastructure/storage/ObjectStorage';
import {
  AgentDataSchema,
  AgentIdSchema,
  ArgumentDataSchema,
  ArgumentIdSchema,
  CitationDataSchema,
  DeductiveStructureSchema,
  EmpiricalStructureSchema,
  hasRequiredFields,
  InductiveStructureSchema,
  parseStorageArray,
  parseStorageData,
  SimulationDataSchema,
  TimestampSchema,
} from '../../../../src/infrastructure/storage/schemas';
import { StorageError } from '../../../../src/shared/errors';
import { ok } from '../../../../src/shared/result';
import { expectOk } from '../../../helpers/result-assertions';

describe('Storage Schemas', () => {
  describe('Primitive Schemas', () => {
    describe('ArgumentIdSchema', () => {
      it('should accept valid ID strings', () => {
        expect(ArgumentIdSchema.safeParse('abc123').success).toBe(true);
        expect(ArgumentIdSchema.safeParse('a'.repeat(256)).success).toBe(true);
      });

      it('should reject empty strings', () => {
        expect(ArgumentIdSchema.safeParse('').success).toBe(false);
      });

      it('should reject strings over 256 characters', () => {
        expect(ArgumentIdSchema.safeParse('a'.repeat(257)).success).toBe(false);
      });
    });

    describe('TimestampSchema', () => {
      it('should accept valid timestamp strings', () => {
        expect(TimestampSchema.safeParse('2024-01-15T10:30:00Z').success).toBe(
          true
        );
        expect(TimestampSchema.safeParse('2024-01-15').success).toBe(true);
      });

      it('should reject empty strings', () => {
        expect(TimestampSchema.safeParse('').success).toBe(false);
      });
    });
  });

  describe('Argument Structure Schemas', () => {
    describe('DeductiveStructureSchema', () => {
      it('should accept valid deductive structure', () => {
        const valid = {
          premises: ['All men are mortal', 'Socrates is a man'],
          conclusion: 'Socrates is mortal',
        };
        expect(DeductiveStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should accept optional form field', () => {
        const valid = {
          premises: ['If A then B', 'A'],
          conclusion: 'B',
          form: 'modus ponens',
        };
        expect(DeductiveStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should reject fewer than 2 premises', () => {
        const invalid = {
          premises: ['Single premise'],
          conclusion: 'Conclusion',
        };
        expect(DeductiveStructureSchema.safeParse(invalid).success).toBe(false);
      });

      it('should reject empty conclusion', () => {
        const invalid = {
          premises: ['Premise 1', 'Premise 2'],
          conclusion: '',
        };
        expect(DeductiveStructureSchema.safeParse(invalid).success).toBe(false);
      });
    });

    describe('InductiveStructureSchema', () => {
      it('should accept valid inductive structure', () => {
        const valid = {
          observations: ['Swan 1 is white', 'Swan 2 is white'],
          generalization: 'All swans are white',
        };
        expect(InductiveStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should accept optional confidence', () => {
        const valid = {
          observations: ['Observation 1', 'Observation 2'],
          generalization: 'Generalization',
          confidence: 0.85,
        };
        expect(InductiveStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should reject confidence outside 0-1 range', () => {
        const invalid = {
          observations: ['Observation 1', 'Observation 2'],
          generalization: 'Generalization',
          confidence: 1.5,
        };
        expect(InductiveStructureSchema.safeParse(invalid).success).toBe(false);
      });
    });

    describe('EmpiricalStructureSchema', () => {
      it('should accept valid empirical structure', () => {
        const valid = {
          evidence: [
            { source: 'Study A', relevance: 'Directly supports claim' },
          ],
          claim: 'The claim being made',
        };
        expect(EmpiricalStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should accept optional methodology', () => {
        const valid = {
          evidence: [{ source: 'Study A', relevance: 'Supports claim' }],
          claim: 'The claim',
          methodology: 'Double-blind RCT',
        };
        expect(EmpiricalStructureSchema.safeParse(valid).success).toBe(true);
      });

      it('should reject empty evidence array', () => {
        const invalid = {
          evidence: [],
          claim: 'The claim',
        };
        expect(EmpiricalStructureSchema.safeParse(invalid).success).toBe(false);
      });
    });
  });

  describe('ArgumentDataSchema', () => {
    const validArgumentData = {
      id: 'arg-123',
      agentId: 'agent-456',
      type: 'deductive' as const,
      content: {
        text: 'Socrates is mortal',
        structure: {
          premises: ['All men are mortal', 'Socrates is a man'],
          conclusion: 'Socrates is mortal',
        },
      },
      timestamp: '2024-01-15T10:30:00Z',
      simulationId: 'sim-789',
      metadata: {
        hash: 'abc123def456',
        shortHash: 'abc123d',
        sequenceNumber: 1,
      },
    };

    it('should accept valid argument data', () => {
      expect(ArgumentDataSchema.safeParse(validArgumentData).success).toBe(
        true
      );
    });

    it('should accept argument with citationIds', () => {
      const withCitations = {
        ...validArgumentData,
        citationIds: ['citation-1', 'citation-2'],
      };
      expect(ArgumentDataSchema.safeParse(withCitations).success).toBe(true);
    });

    it('should accept rebuttal fields', () => {
      const rebuttal = {
        ...validArgumentData,
        targetArgumentId: 'target-123',
        rebuttalType: 'logical' as const,
      };
      expect(ArgumentDataSchema.safeParse(rebuttal).success).toBe(true);
    });

    it('should accept concession fields', () => {
      const concession = {
        ...validArgumentData,
        concessionType: 'partial' as const,
        conditions: 'Under certain circumstances',
        explanation: 'I concede because...',
      };
      expect(ArgumentDataSchema.safeParse(concession).success).toBe(true);
    });

    it('should reject invalid argument type', () => {
      const invalid = {
        ...validArgumentData,
        type: 'invalid-type',
      };
      expect(ArgumentDataSchema.safeParse(invalid).success).toBe(false);
    });

    it('should accept all ArgumentType enum values', () => {
      // ARCHITECTURE: This test ensures Zod schema stays in sync with domain ArgumentType enum
      // If you add a new ArgumentType, add it here too
      const argumentTypes = ['deductive', 'inductive', 'empirical'] as const;

      for (const type of argumentTypes) {
        // Create appropriate structure for each type
        const structure =
          type === 'deductive'
            ? { premises: ['P1', 'P2'], conclusion: 'C' }
            : type === 'inductive'
              ? { observations: ['O1', 'O2'], generalization: 'G' }
              : { evidence: [{ source: 'S', relevance: 'R' }], claim: 'C' };

        const data = {
          ...validArgumentData,
          type,
          content: { text: 'Test', structure },
        };
        const result = ArgumentDataSchema.safeParse(data);
        expect(result.success, `ArgumentType '${type}' should be valid`).toBe(
          true
        );
      }
    });
  });

  describe('SimulationDataSchema', () => {
    const legacyDebate = {
      id: 'sim-123',
      topic: 'Should AI be regulated?',
      createdAt: '2024-01-15T10:00:00Z',
      status: 'active',
      participantIds: ['agent-1', 'agent-2'],
      argumentIds: ['arg-1', 'arg-2'],
      votesToClose: [],
    };

    const ballot = {
      agentId: 'agent-1',
      proposalIds: ['proposal-1'],
      timestamp: '2024-01-15T12:00:00Z',
    };

    const objection = {
      objectionId: 'objection-1',
      proposalId: 'proposal-1',
      agentId: 'agent-1',
      severity: 'concern',
    };

    const resolution = {
      objectionId: 'objection-1',
      agentId: 'agent-1',
      note: 'Costs confirmed.',
      timestamp: '2024-01-15T11:00:00Z',
    };

    const decision = {
      type: 'decision',
      id: 'dec-123',
      topic: 'Choose a park design',
      createdAt: '2024-01-15T10:00:00Z',
      status: 'decided',
      config: {
        minProposalsBeforeVoting: 1,
        maxTitleLength: 100,
        maxContentLength: 4000,
        maxProposals: 500,
        votingMechanism: 'approval',
        requireNoBlockingObjections: true,
        votingRules: {
          requireUnanimity: false,
          minimumParticipation: 0.5,
          allowAbstention: true,
          approvalThreshold: 0.75,
          tieBreaker: 'most_evaluations',
          countAbstentions: false,
        },
      },
      participantIds: ['agent-1'],
      proposalIds: ['proposal-1'],
      evaluationIds: ['evaluation-1'],
      objections: [objection],
      resolutions: [resolution],
      ballots: [ballot],
      winningProposalId: 'proposal-1',
      decidedBy: 'agent-1',
    };

    it('loads a legacy record as a debate without a change to the input', () => {
      const result = SimulationDataSchema.safeParse(legacyDebate);
      expect(result).toMatchObject({
        success: true,
        data: { ...legacyDebate, type: 'debate' },
      });
      expect(legacyDebate).not.toHaveProperty('type');
    });

    it.each(['active', 'voting', 'closed'])(
      'loads an explicit debate with status %s',
      (status) => {
        const data = { ...legacyDebate, type: 'debate', status };
        expect(SimulationDataSchema.safeParse(data)).toMatchObject({
          success: true,
          data,
        });
      }
    );

    it.each(['unknown', null, undefined])('rejects type %s', (type) => {
      const result = SimulationDataSchema.safeParse({ ...legacyDebate, type });
      expect(result).toMatchObject({ success: false });
    });

    it.each([
      'gathering_proposals',
      'evaluating',
      'voting',
      'decided',
      'abandoned',
    ])('retains the decision fields and config with status %s', (status) => {
      const data = { ...decision, status };
      expect(SimulationDataSchema.safeParse(data)).toEqual({
        success: true,
        data,
      });
    });

    it('rejects a decision at the debate read boundary during voting', async () => {
      const id = expectOk(SimulationIdGenerator.fromHash('a'.repeat(64)));
      const data = {
        ...decision,
        id,
        status: 'voting',
        createdAt: '2024-01-15T10:00:00.000Z',
        participantIds: [],
        ballots: [],
        argumentIds: [],
        votesToClose: [],
      };
      const storage = new ObjectStorage();
      vi.spyOn(storage, 'retrieve').mockResolvedValue(
        ok({ id, type: 'simulations', data, timestamp: data.createdAt })
      );
      const repository = new FileSimulationRepository(storage);

      await expect(repository.findById(id)).resolves.toHaveProperty('error');
    });

    it('rejects a debate status in a decision', () => {
      const result = SimulationDataSchema.safeParse({
        ...decision,
        status: 'active',
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: ['status'] }] },
      });
    });

    it('rejects a decision config with an invalid proposal range', () => {
      const result = SimulationDataSchema.safeParse({
        ...decision,
        config: { ...decision.config, minProposalsBeforeVoting: 501 },
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: ['config'] }] },
      });
    });

    it.each([
      { field: 'proposalIds', item: 'proposal-1', max: 500 },
      { field: 'evaluationIds', item: 'evaluation-1', max: 5000 },
      { field: 'objections', item: objection, max: 5000 },
      { field: 'participantIds', item: 'agent-1', max: 500 },
    ])('accepts $max $field but rejects one more', ({ field, item, max }) => {
      const entries = Array.from({ length: max }, () => item);
      expect(
        SimulationDataSchema.safeParse({ ...decision, [field]: entries })
          .success
      ).toBe(true);
      const result = SimulationDataSchema.safeParse({
        ...decision,
        [field]: [...entries, item],
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: [field] }] },
      });
    });

    it('rejects more ballots than participants', () => {
      const result = SimulationDataSchema.safeParse({
        ...decision,
        participantIds: [],
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: ['ballots'] }] },
      });
    });

    it.each([
      { group: 'C0', control: '\u0000' },
      { group: 'C1', control: '\u0085' },
    ])(
      'rejects a $group control character in the decision topic',
      ({ control }) => {
        const result = SimulationDataSchema.safeParse({
          ...decision,
          topic: `Choose${control}a design`,
        });
        expect(result).toMatchObject({
          success: false,
          error: { issues: [{ path: ['topic'] }] },
        });
      }
    );

    it('accepts a decision topic of 500 Unicode code points but rejects one more', () => {
      const topic = '𐐀'.repeat(500);
      expect(
        SimulationDataSchema.safeParse({ ...decision, topic }).success
      ).toBe(true);
      const result = SimulationDataSchema.safeParse({
        ...decision,
        topic: `${topic}a`,
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: ['topic'] }] },
      });
    });

    it.each([
      { field: 'id', text: 'a'.repeat(257) },
      { field: 'createdAt', text: 'a'.repeat(28) },
    ])('rejects an overlong decision $field', ({ field, text }) => {
      const result = SimulationDataSchema.safeParse({
        ...decision,
        [field]: text,
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: [field] }] },
      });
    });

    it('rejects an overlong resolution note', () => {
      const result = SimulationDataSchema.safeParse({
        ...decision,
        resolutions: [{ ...resolution, note: 'a'.repeat(1001) }],
      });
      expect(result).toMatchObject({
        success: false,
        error: { issues: [{ path: ['resolutions', 0, 'note'] }] },
      });
    });

    it('should accept simulation with votes', () => {
      const withVotes = {
        ...legacyDebate,
        status: 'voting' as const,
        votesToClose: [
          {
            agentId: 'agent-1',
            vote: true,
            reason: 'Reached consensus',
            timestamp: '2024-01-15T12:00:00Z',
          },
        ],
      };
      expect(SimulationDataSchema.safeParse(withVotes).success).toBe(true);
    });

    it('should reject topic over 500 characters', () => {
      const invalid = {
        ...legacyDebate,
        topic: 'a'.repeat(501),
      };
      expect(SimulationDataSchema.safeParse(invalid).success).toBe(false);
    });

    it('should reject invalid status', () => {
      const invalid = {
        ...legacyDebate,
        status: 'invalid-status',
      };
      expect(SimulationDataSchema.safeParse(invalid).success).toBe(false);
    });
  });

  describe('CitationDataSchema', () => {
    // Schema matches FileCitationRepository save format with CitationType enum values
    const validCitationData = {
      id: 'citation-123',
      source: 'Smith et al. (2023)',
      type: 'paper' as const, // Matches CitationType.PAPER
      createdAt: '2024-01-15T10:00:00Z',
      simulationId: 'sim-123',
    };

    it('should accept valid citation data', () => {
      expect(CitationDataSchema.safeParse(validCitationData).success).toBe(
        true
      );
    });

    it('should accept citation with all optional fields', () => {
      const full = {
        ...validCitationData,
        quote: 'The results clearly show...',
        doi: '10.1234/example',
        url: 'https://example.com/paper',
        page: 42,
        authors: ['John Smith', 'Jane Doe'],
        year: 2023,
      };
      expect(CitationDataSchema.safeParse(full).success).toBe(true);
    });

    it('should reject negative page number', () => {
      const invalid = {
        ...validCitationData,
        page: -1,
      };
      expect(CitationDataSchema.safeParse(invalid).success).toBe(false);
    });

    it('should reject invalid citation type', () => {
      const invalid = {
        ...validCitationData,
        type: 'invalid-type',
      };
      expect(CitationDataSchema.safeParse(invalid).success).toBe(false);
    });

    it('should accept all CitationType enum values', () => {
      // ARCHITECTURE: This test ensures Zod schema stays in sync with domain CitationType enum
      // If you add a new CitationType, add it here too
      const citationTypes = [
        'paper',
        'report',
        'book',
        'website',
        'study',
      ] as const;

      for (const type of citationTypes) {
        const data = { ...validCitationData, type };
        const result = CitationDataSchema.safeParse(data);
        expect(result.success, `CitationType '${type}' should be valid`).toBe(
          true
        );
      }
    });
  });

  describe('AgentDataSchema', () => {
    const validAgentData = {
      id: 'agent-123',
      name: 'Test Agent',
      type: 'llm' as const,
      capabilities: ['debate', 'reasoning'],
    };

    it('should accept valid agent data', () => {
      expect(AgentDataSchema.safeParse(validAgentData).success).toBe(true);
    });

    it('should accept agent with all optional fields', () => {
      const full = {
        ...validAgentData,
        description: 'A test agent for debates',
        model: 'gpt-4',
        instructions: 'Be helpful and concise',
        filePath: '/agents/test.md',
      };
      expect(AgentDataSchema.safeParse(full).success).toBe(true);
    });

    it('should reject invalid agent type', () => {
      const invalid = {
        ...validAgentData,
        type: 'robot',
      };
      expect(AgentDataSchema.safeParse(invalid).success).toBe(false);
    });
  });

  describe('parseStorageData', () => {
    it('should return Ok for valid data', () => {
      const data = { id: 'test-123' };
      const result = parseStorageData(AgentIdSchema, data.id, 'agentId');

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value).toBe('test-123');
      }
    });

    it('should return Err with StorageError for invalid data', () => {
      const result = parseStorageData(AgentIdSchema, '', 'agentId');

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error).toBeInstanceOf(StorageError);
        expect(result.error.operation).toBe('parse');
        expect(result.error.message).toContain('Invalid agentId data');
      }
    });

    it('should include validation error details in message', () => {
      const invalidSimulation = {
        id: 'sim-123',
        topic: '', // Too short
        createdAt: '2024-01-15T10:00:00Z',
        status: 'invalid', // Invalid enum
        participantIds: [],
        argumentIds: [],
        votesToClose: [],
      };

      const result = parseStorageData(
        SimulationDataSchema,
        invalidSimulation,
        'simulation'
      );

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('topic');
      }
    });
  });

  describe('parseStorageArray', () => {
    it('should parse array of valid items', () => {
      const ids = ['id-1', 'id-2', 'id-3'];
      const result = parseStorageArray(AgentIdSchema, ids, 'agentId');

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value).toEqual(['id-1', 'id-2', 'id-3']);
      }
    });

    it('should return error for first invalid item', () => {
      const ids = ['id-1', '', 'id-3'];
      const result = parseStorageArray(AgentIdSchema, ids, 'agentId');

      expect(result.isErr()).toBe(true);
      if (result.isErr()) {
        expect(result.error.message).toContain('agentId[1]');
      }
    });

    it('should return empty array for empty input', () => {
      const result = parseStorageArray(AgentIdSchema, [], 'agentId');

      expect(result.isOk()).toBe(true);
      if (result.isOk()) {
        expect(result.value).toEqual([]);
      }
    });
  });

  describe('hasRequiredFields', () => {
    it('should return true when all fields exist', () => {
      const data = { id: '123', name: 'test', value: 42 };
      expect(hasRequiredFields(data, ['id', 'name'])).toBe(true);
    });

    it('should return false when field is missing', () => {
      const data = { id: '123' };
      expect(hasRequiredFields(data, ['id', 'name'])).toBe(false);
    });

    it('should return false for null', () => {
      expect(hasRequiredFields(null, ['id'])).toBe(false);
    });

    it('should return false for non-objects', () => {
      expect(hasRequiredFields('string', ['length'])).toBe(false);
      expect(hasRequiredFields(123, [])).toBe(false);
      expect(hasRequiredFields(undefined, [])).toBe(false);
    });

    it('should return true for empty field list', () => {
      expect(hasRequiredFields({}, [])).toBe(true);
    });

    it('should accept fields with undefined values', () => {
      const data = { id: '123', name: undefined };
      expect(hasRequiredFields(data, ['id', 'name'])).toBe(true);
    });
  });
});

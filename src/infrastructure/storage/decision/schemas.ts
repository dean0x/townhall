import { z } from 'zod';
import type { ICryptoService } from '../../../core/services/ICryptoService';
import type { IAction } from '../../../core/simulation/IAction';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import { SimulationIdGenerator } from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import { StorageError, type ValidationError } from '../../../shared/errors';
import type { Result } from '../../../shared/result';
import { hasControlChars } from '../../../shared/text';
import {
  EVALUATION_ACTION_TYPE,
  Evaluation,
  EvaluationSentiment,
  OBJECTION_ACTION_TYPE,
  Objection,
  ObjectionSeverity,
  PROPOSAL_ACTION_TYPE,
  Proposal,
} from '../../../simulations/decision/entities';
import { ProposalIdGenerator } from '../../../simulations/decision/value-objects/ProposalId';
import { decisionTextSchema, parseStorageData } from '../schemas';

type HashService = Pick<ICryptoService, 'hash'>;

export interface DecisionRecordCodec<TRecord extends IAction<string>> {
  readonly type: 'proposals' | 'evaluations' | 'objections';
  decode(data: unknown, crypto: HashService): Result<TRecord, StorageError>;
}

function identitySchema<T>(
  max: number,
  parse: (value: string) => Result<T, ValidationError>
) {
  return z
    .string()
    .max(max, { abort: true })
    .transform((value, ctx) => {
      if (!hasControlChars(value)) {
        const parsed = parse(value);
        if (parsed.isOk()) return parsed.value;
      }
      ctx.addIssue({ code: 'custom', message: 'Invalid identity field' });
      return z.NEVER;
    });
}

function textSchema(max: number, allowNewlineTab = false) {
  return decisionTextSchema(max).refine(
    (text) => !hasControlChars(text, { allowNewlineTab }),
    { message: 'Text must not contain control characters' }
  );
}

const actionFields = {
  simulationId: identitySchema(64, SimulationIdGenerator.fromHash),
  agentId: identitySchema(36, AgentIdGenerator.fromString),
  timestamp: identitySchema(27, TimestampGenerator.fromString),
  textContent: textSchema(10_000, true),
};
const targetProposalId = identitySchema(64, ProposalIdGenerator.fromHash);

function recordCodec<TData, TRecord extends IAction<string>>(
  type: DecisionRecordCodec<TRecord>['type'],
  schema: z.ZodType<TData>,
  create: (
    data: NoInfer<TData>,
    crypto: HashService
  ) => Result<TRecord, ValidationError>
): DecisionRecordCodec<TRecord> {
  return {
    type,
    decode(data, crypto) {
      return parseStorageData(schema, data, type).andThen((parsed) =>
        create(parsed, crypto).mapErr(
          (error) => new StorageError(error.message, 'parse')
        )
      );
    },
  };
}

export const proposalRecordCodec = recordCodec(
  'proposals',
  z.object({
    ...actionFields,
    actionType: z.literal(PROPOSAL_ACTION_TYPE),
    title: textSchema(200),
    category: textSchema(50).optional(),
  }),
  ({ category, ...data }, crypto) =>
    Proposal.create(
      category === undefined ? data : { ...data, category },
      crypto
    )
);

export const evaluationRecordCodec = recordCodec(
  'evaluations',
  z.object({
    ...actionFields,
    actionType: z.literal(EVALUATION_ACTION_TYPE),
    targetProposalId,
    sentiment: z.enum(EvaluationSentiment),
  }),
  Evaluation.create
);

export const objectionRecordCodec = recordCodec(
  'objections',
  z.object({
    ...actionFields,
    actionType: z.literal(OBJECTION_ACTION_TYPE),
    targetProposalId,
    severity: z.enum(ObjectionSeverity),
  }),
  Objection.create
);

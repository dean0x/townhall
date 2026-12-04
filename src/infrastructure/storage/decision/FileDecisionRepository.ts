import { z } from 'zod';
import { AgentIdGenerator } from '../../../core/value-objects/AgentId';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../../core/value-objects/SimulationId';
import { TimestampGenerator } from '../../../core/value-objects/Timestamp';
import {
  ConflictError,
  NotFoundError,
  StorageError,
  type ValidationError,
} from '../../../shared/errors';
import { combineResults, err, ok, type Result } from '../../../shared/result';
import {
  ApprovalBallot,
  DecisionSimulation,
  EvaluationIdGenerator,
  isTerminalStatus,
  ObjectionIdGenerator,
  ProposalIdGenerator,
} from '../../../simulations/decision';
import type { IDecisionRepository } from '../../../simulations/decision/repositories/IDecisionRepository';
import { FileSimulationStore } from '../FileSimulationRepository';
import {
  DecisionSimulationDataSchema,
  parseStorageData,
  type SimulationData,
} from '../schemas';

type DecisionData = Extract<SimulationData, { type: 'decision' }>;
type WriteResult = Promise<Result<SimulationId, StorageError | ConflictError>>;

function domainField<T, U>(
  schema: z.ZodType<T>,
  parse: (value: T) => Result<U, ValidationError>
) {
  return schema.transform((value, ctx) => {
    const result = parse(value);
    if (result.isOk()) return result.value;
    ctx.addIssue({ code: 'custom', message: result.error.message });
    return z.NEVER;
  });
}

const text = z.string();
const agentId = domainField(text, AgentIdGenerator.fromString);
const proposalId = domainField(text, ProposalIdGenerator.fromHash);
const objectionId = domainField(text, ObjectionIdGenerator.fromHash);
const timestamp = domainField(text, TimestampGenerator.fromString);
const { ballots, objections, resolutions } = DecisionSimulationDataSchema.shape;
const decisionFields = z.object({
  id: domainField(text, SimulationIdGenerator.fromHash),
  createdAt: timestamp,
  participantIds: z.array(agentId),
  proposalIds: z.array(proposalId),
  evaluationIds: z.array(domainField(text, EvaluationIdGenerator.fromHash)),
  objections: objections.out
    .unwrap()
    .element.extend({ objectionId, proposalId, agentId })
    .array(),
  resolutions: resolutions.out
    .unwrap()
    .element.extend({ objectionId, agentId, timestamp })
    .array(),
  ballots: domainField(ballots, (entries) =>
    combineResults(entries.map(ApprovalBallot.create))
  ),
  winningProposalId: proposalId.nullable(),
  decidedBy: agentId.nullable(),
});

export class FileDecisionRepository
  extends FileSimulationStore<DecisionSimulation, 'decision'>
  implements IDecisionRepository
{
  constructor(
    storage: ConstructorParameters<typeof FileSimulationStore>[0],
    basePath = '.townhall'
  ) {
    super(storage, basePath, 'decision');
  }

  public create(simulation: DecisionSimulation): WriteResult {
    return this.write(simulation, true);
  }

  public async save(simulation: DecisionSimulation): WriteResult {
    const stored = await this.findById(simulation.id);
    if (stored.isOk() && isTerminalStatus(stored.value.status)) {
      return err(new ConflictError('Decision is already closed'));
    }
    if (stored.isErr() && !(stored.error instanceof NotFoundError)) {
      return err(new StorageError(stored.error.message, 'write'));
    }
    return this.write(simulation, stored.isErr());
  }

  private async write(
    simulation: DecisionSimulation,
    exclusive: boolean
  ): WriteResult {
    const data = parseStorageData(
      DecisionSimulationDataSchema,
      simulation,
      'decision'
    );
    if (data.isErr()) return err(data.error);
    const stored = await this.storage.store('simulations', data.value, {
      exclusive,
    });
    if (stored.isOk()) return ok(simulation.id);
    return err(
      stored.error.operation === 'conflict'
        ? new ConflictError(stored.error.message)
        : stored.error
    );
  }

  protected readonly deserialize = FileDecisionRepository.deserialize;

  public static deserialize(
    data: DecisionData
  ): Result<DecisionSimulation, StorageError> {
    return parseStorageData(decisionFields, data, 'decision').andThen(
      (fields) =>
        DecisionSimulation.reconstitute({ ...data, ...fields }).mapErr(
          (error) => new StorageError(error.message, 'deserialize')
        )
    );
  }
}

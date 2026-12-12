import type { ICryptoService } from '../../core/services/ICryptoService';
import type { ISimulation } from '../../core/simulation/ISimulation';
import { SimulationTypeFactory } from '../../core/simulation/SimulationType';
import type { AgentId } from '../../core/value-objects/AgentId';
import {
  type SimulationId,
  SimulationIdGenerator,
} from '../../core/value-objects/SimulationId';
import type { Timestamp } from '../../core/value-objects/Timestamp';
import {
  BusinessRuleError,
  type ConflictError,
  type NotFoundError,
  ValidationError,
} from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import { hasControlChars } from '../../shared/text';
import {
  ApprovalBallot,
  type CreateApprovalBallotParams,
} from './ApprovalBallot';
import {
  DEFAULT_DECISION_CONFIG,
  type DecisionSimulationConfig,
  MAX_DECISION_EVALUATIONS,
  MAX_DECISION_OBJECTIONS,
  MAX_DECISION_PARTICIPANTS,
  validateDecisionConfig,
} from './DecisionSimulationConfig';
import {
  DECISION_RECORD_BYTE_BUDGET,
  decisionCompletionReserve,
  decisionContentBytes,
} from './decisionByteBudget';
import { normalizeDecisionText } from './entities/actionFields';
import type { Evaluation } from './entities/Evaluation';
import { type Objection, ObjectionSeverity } from './entities/Objection';
import type { Proposal } from './entities/Proposal';
import {
  canTransitionTo,
  DecisionStatus,
  isValidDecisionStatus,
} from './value-objects/DecisionStatus';
import type { EvaluationId } from './value-objects/EvaluationId';
import {
  type ObjectionId,
  ObjectionIdGenerator,
} from './value-objects/ObjectionId';
import {
  type ProposalId,
  ProposalIdGenerator,
} from './value-objects/ProposalId';

export interface CreateDecisionSimulationParams {
  readonly topic: string;
  readonly createdAt: Timestamp;
  readonly cryptoService: Pick<ICryptoService, 'hash'>;
  readonly config?: unknown;
}

export interface DecisionObjectionRecord {
  readonly objectionId: ObjectionId;
  readonly proposalId: ProposalId;
  readonly agentId: AgentId;
  readonly severity: ObjectionSeverity;
}

export interface DecisionObjectionResolution {
  readonly objectionId: ObjectionId;
  readonly agentId: AgentId;
  readonly note: string;
  readonly timestamp: Timestamp;
}

interface DecisionState<TBallot = ApprovalBallot> {
  readonly status: DecisionStatus;
  readonly participantIds: readonly AgentId[];
  readonly proposalIds: readonly ProposalId[];
  readonly evaluationIds: readonly EvaluationId[];
  readonly objections: readonly DecisionObjectionRecord[];
  readonly resolutions: readonly DecisionObjectionResolution[];
  readonly ballots: readonly TBallot[];
  readonly winningProposalId: ProposalId | null;
  readonly decidedBy: AgentId | null;
}

const MAX_TOPIC_LENGTH = 500;
const EMPTY_LIST: readonly never[] = Object.freeze([]);

type UpdateResult = Result<
  DecisionSimulation,
  BusinessRuleError | ValidationError
>;
type DecisionRefError = ConflictError | NotFoundError | ValidationError;

/**
 * An immutable decision. Each accepted action returns the next state.
 * Proposal, evaluation, and objection authors join before the vote.
 * The vote fixes the participant list and closes the action records.
 *
 * Status path: `gathering_proposals` → `evaluating` → `voting` → `decided`.
 * Each of the three open statuses can also go to `abandoned`.
 */
export class DecisionSimulation
  implements ISimulation<DecisionSimulationConfig, DecisionStatus>
{
  public readonly type = SimulationTypeFactory.DECISION;

  private constructor(
    public readonly id: SimulationId,
    public readonly topic: string,
    public readonly createdAt: Timestamp,
    public readonly config: DecisionSimulationConfig,
    public readonly status: DecisionStatus = DecisionStatus.GATHERING_PROPOSALS,
    public readonly participantIds: readonly AgentId[] = EMPTY_LIST,
    public readonly proposalIds: readonly ProposalId[] = EMPTY_LIST,
    public readonly evaluationIds: readonly EvaluationId[] = EMPTY_LIST,
    public readonly objections: readonly DecisionObjectionRecord[] = EMPTY_LIST,
    public readonly resolutions: readonly DecisionObjectionResolution[] = EMPTY_LIST,
    public readonly ballots: readonly ApprovalBallot[] = EMPTY_LIST,
    public readonly winningProposalId: ProposalId | null = null,
    public readonly decidedBy: AgentId | null = null
  ) {
    Object.freeze(this);
  }

  /**
   * Create a decision with no participants or proposals.
   * @example DecisionSimulation.create({ topic: 'Park design', createdAt, cryptoService })
   */
  public static create({
    topic: inputTopic,
    createdAt,
    cryptoService,
    config: inputConfig,
  }: CreateDecisionSimulationParams): Result<
    DecisionSimulation,
    ValidationError
  > {
    const parsedTopic = parseTopic(inputTopic);
    if (parsedTopic.isErr()) return err(parsedTopic.error);
    const topic = parsedTopic.value;

    const config =
      inputConfig === undefined
        ? ok(DEFAULT_DECISION_CONFIG)
        : validateDecisionConfig(inputConfig);
    return config.andThen((validConfig) =>
      SimulationIdGenerator.fromTypedTopicAndTimestamp(
        SimulationTypeFactory.DECISION,
        topic,
        createdAt,
        cryptoService
      ).map((id) => new DecisionSimulation(id, topic, createdAt, validConfig))
    );
  }

  /** Restore a decision after the adapter parses its identity fields. */
  public static reconstitute(
    input: DecisionState<CreateApprovalBallotParams> & {
      readonly id: SimulationId;
      readonly topic: string;
      readonly createdAt: Timestamp;
      readonly config: unknown;
    }
  ): Result<DecisionSimulation, ValidationError> {
    const topic = parseTopic(input.topic);
    if (topic.isErr()) return err(topic.error);
    return validateDecisionConfig(input.config).andThen((config) => {
      const sizes = checkStoredSizes(input, config);
      if (sizes.isErr()) return err(sizes.error);
      const records = checkStoredRecords(input);
      if (records.isErr()) return err(records.error);
      const ballots = restoreBallots(input.ballots, records.value);
      if (ballots.isErr()) return err(ballots.error);
      const simulation = new DecisionSimulation(
        input.id,
        topic.value,
        input.createdAt,
        config,
        input.status,
        Object.freeze([...input.participantIds]),
        Object.freeze([...input.proposalIds]),
        Object.freeze([...input.evaluationIds]),
        Object.freeze(
          input.objections.map((entry) => Object.freeze({ ...entry }))
        ),
        Object.freeze(
          input.resolutions.map((entry) => Object.freeze({ ...entry }))
        ),
        ballots.value,
        input.winningProposalId,
        input.decidedBy
      );
      return simulation.checkStoredPhase().map(() => simulation);
    });
  }

  /**
   * Record a proposal before the vote. Enter evaluation when the proposal count reaches the minimum.
   * @example sim.recordProposal(proposal)
   */
  public recordProposal(proposal: Proposal): UpdateResult {
    return this.checkAction(proposal.simulationId).andThen(() => {
      if (this.proposalIds.length >= this.config.maxProposals) {
        return limitError('proposals', this.config.maxProposals);
      }
      if (this.proposalIds.includes(proposal.id)) {
        return err(new BusinessRuleError('Proposal is already recorded'));
      }
      return this.join(proposal.agentId).andThen((participantIds) => {
        const proposalIds = Object.freeze([...this.proposalIds, proposal.id]);
        const status =
          proposalIds.length >= this.config.minProposalsBeforeVoting
            ? DecisionStatus.EVALUATING
            : this.status;
        return this.withContentChanges({ participantIds, proposalIds, status });
      });
    });
  }

  /**
   * Record an evaluation of a known proposal before the vote.
   * @example sim.recordEvaluation(evaluation)
   */
  public recordEvaluation(evaluation: Evaluation): UpdateResult {
    return this.checkAction(
      evaluation.simulationId,
      evaluation.targetProposalId
    ).andThen(() => {
      if (this.evaluationIds.length >= MAX_DECISION_EVALUATIONS) {
        return limitError('evaluations', MAX_DECISION_EVALUATIONS);
      }
      if (this.evaluationIds.includes(evaluation.id)) {
        return err(new BusinessRuleError('Evaluation is already recorded'));
      }
      return this.join(evaluation.agentId).andThen((participantIds) =>
        this.withContentChanges({
          participantIds,
          evaluationIds: Object.freeze([...this.evaluationIds, evaluation.id]),
        })
      );
    });
  }

  /**
   * Record an objection to a known proposal before the vote.
   * @example sim.recordObjection(objection)
   */
  public recordObjection(objection: Objection): UpdateResult {
    return this.checkAction(
      objection.simulationId,
      objection.targetProposalId
    ).andThen(() => {
      if (this.objections.length >= MAX_DECISION_OBJECTIONS) {
        return limitError('objections', MAX_DECISION_OBJECTIONS);
      }
      if (
        this.objections.some(({ objectionId }) => objectionId === objection.id)
      ) {
        return err(new BusinessRuleError('Objection is already recorded'));
      }
      return this.join(objection.agentId).andThen((participantIds) => {
        const record = Object.freeze({
          objectionId: objection.id,
          proposalId: objection.targetProposalId,
          agentId: objection.agentId,
          severity: objection.severity,
        });
        return this.withContentChanges({
          participantIds,
          objections: Object.freeze([...this.objections, record]),
        });
      });
    });
  }

  /**
   * Record a resolution from the objection author before the vote.
   * @example sim.resolveObjection(objection.id, objection.agentId, 'Costs confirmed.', timestamp)
   */
  public resolveObjection(
    objectionId: ObjectionId,
    resolverId: AgentId,
    note: string,
    timestamp: Timestamp
  ): UpdateResult {
    return this.checkPreVote().andThen(() => {
      const objection = this.objections.find(
        (entry) => entry.objectionId === objectionId
      );
      if (objection === undefined) {
        return err(
          new BusinessRuleError('Objection is not recorded in this decision')
        );
      }
      if (objection.agentId !== resolverId) {
        return err(
          new BusinessRuleError('Only the objection author can resolve it')
        );
      }
      if (this.resolutions.some((entry) => entry.objectionId === objectionId)) {
        return err(new BusinessRuleError('Objection is already resolved'));
      }
      return normalizeDecisionText(note, 'note').andThen((normalizedNote) => {
        const resolution = Object.freeze({
          objectionId,
          agentId: resolverId,
          note: normalizedNote,
          timestamp,
        });
        return this.withContentChanges({
          resolutions: Object.freeze([...this.resolutions, resolution]),
        });
      });
    });
  }

  /**
   * Check for an unresolved blocker on one proposal or on the whole decision.
   * @example sim.hasOpenBlockingObjections(proposal.id)
   */
  public hasOpenBlockingObjections(targetId?: ProposalId): boolean {
    return this.countOpenBlockingObjections(targetId) > 0;
  }

  public countOpenBlockingObjections(targetId?: ProposalId): number {
    const resolved = new Set(
      this.resolutions.map(({ objectionId }) => objectionId)
    );
    let count = 0;
    for (const { objectionId, proposalId, severity } of this.objections) {
      if (
        (targetId === undefined || targetId === proposalId) &&
        severity === ObjectionSeverity.BLOCKING &&
        !resolved.has(objectionId)
      ) {
        count += 1;
      }
    }
    return count;
  }

  /**
   * Start the vote from evaluation.
   * An open blocking objection stops the vote unless the config allows it.
   * @example sim.transitionToVoting()
   */
  public transitionToVoting(): Result<DecisionSimulation, BusinessRuleError> {
    if (!canTransitionTo(this.status, DecisionStatus.VOTING)) {
      return err(
        new BusinessRuleError(
          'The decision must be in evaluation before voting'
        )
      );
    }
    if (
      this.config.requireNoBlockingObjections &&
      this.hasOpenBlockingObjections()
    ) {
      return err(
        new BusinessRuleError('Resolve blocking objections before voting')
      );
    }
    return ok(this.withChanges({ status: DecisionStatus.VOTING }));
  }

  /**
   * Record one ballot per participant during the vote.
   * @example sim.recordBallot({ agentId, proposalIds: [proposal.id], timestamp })
   */
  public recordBallot(input: CreateApprovalBallotParams): UpdateResult {
    if (this.status !== DecisionStatus.VOTING) {
      return err(new BusinessRuleError('Ballots are allowed only in voting'));
    }
    return ApprovalBallot.create(input).andThen((ballot) => {
      if (!this.participantIds.includes(ballot.agentId)) {
        return err(new BusinessRuleError('Only a participant can vote'));
      }
      if (this.ballots.some(({ agentId }) => agentId === ballot.agentId)) {
        return err(new BusinessRuleError('Agent has already voted'));
      }
      if (ballot.proposalIds.some((id) => !this.proposalIds.includes(id))) {
        return err(
          new ValidationError(
            'Ballot proposal is not recorded in this decision',
            'proposalIds'
          )
        );
      }
      return ok(
        this.withChanges({ ballots: Object.freeze([...this.ballots, ballot]) })
      );
    });
  }

  /** Check if a participant can close the vote before the caller tallies it. */
  public checkCanDecide(decidedBy: AgentId): Result<void, BusinessRuleError> {
    if (!canTransitionTo(this.status, DecisionStatus.DECIDED)) {
      return err(new BusinessRuleError('Only a decision in voting can close'));
    }
    return this.checkDecider(decidedBy);
  }

  private checkDecider(decidedBy: AgentId): Result<void, BusinessRuleError> {
    if (!this.participantIds.includes(decidedBy)) {
      return err(new BusinessRuleError('Only a participant can decide'));
    }
    const ballotCount = this.ballots.length;
    if (
      ballotCount === 0 ||
      ballotCount / this.participantIds.length <
        this.config.votingRules.minimumParticipation
    ) {
      return err(
        new BusinessRuleError('The vote has too few ballots to close')
      );
    }
    if (
      !this.config.votingRules.allowAbstention &&
      ballotCount !== this.participantIds.length
    ) {
      return err(new BusinessRuleError('Every participant must vote to close'));
    }
    return ok(undefined);
  }

  /**
   * Close the vote with a proposal from this decision or with no winner.
   * @example sim.decide({ winningProposalId: proposal.id, decidedBy: agentId })
   */
  public decide({
    winningProposalId,
    decidedBy,
  }: {
    readonly winningProposalId: ProposalId | null;
    readonly decidedBy: AgentId;
  }): UpdateResult {
    const eligible = this.checkCanDecide(decidedBy);
    if (eligible.isErr()) return err(eligible.error);
    if (
      winningProposalId !== null &&
      !this.proposalIds.includes(winningProposalId)
    ) {
      return err(
        new ValidationError(
          'Winning proposal is not recorded in this decision',
          'winningProposalId'
        )
      );
    }
    return ok(
      this.withChanges({
        status: DecisionStatus.DECIDED,
        winningProposalId,
        decidedBy,
      })
    );
  }

  /**
   * Abandon a decision in any open status.
   * @example sim.abandon()
   */
  public abandon(): Result<DecisionSimulation, BusinessRuleError> {
    if (!canTransitionTo(this.status, DecisionStatus.ABANDONED)) {
      return err(new BusinessRuleError('The decision is already closed'));
    }
    return ok(this.withChanges({ status: DecisionStatus.ABANDONED }));
  }

  /**
   * Remove a participant before the vote. Keep their action records.
   * @example sim.removeParticipant(agentId)
   */
  public removeParticipant(
    agentId: AgentId
  ): Result<DecisionSimulation, BusinessRuleError> {
    return this.checkPreVote().map(() =>
      this.withChanges({
        participantIds: Object.freeze(
          this.participantIds.filter((id) => id !== agentId)
        ),
      })
    );
  }

  /**
   * Find the ID of a recorded proposal by full ID or unique prefix.
   * @example sim.resolveProposalRef(proposal.id.slice(0, 7))
   */
  public resolveProposalRef(
    ref: unknown
  ): Result<ProposalId, DecisionRefError> {
    return ProposalIdGenerator.expandShortHash(ref, this.proposalIds);
  }

  /**
   * Find the ID of a recorded objection by full ID or unique prefix.
   * @example sim.resolveObjectionRef(objection.id.slice(0, 7))
   */
  public resolveObjectionRef(
    ref: unknown
  ): Result<ObjectionId, DecisionRefError> {
    return ObjectionIdGenerator.expandShortHash(
      ref,
      this.objections.map(({ objectionId }) => objectionId)
    );
  }

  /** Check if this decision can accept actions before the vote. */
  public checkPreVote(): Result<void, BusinessRuleError> {
    if (
      this.status !== DecisionStatus.GATHERING_PROPOSALS &&
      this.status !== DecisionStatus.EVALUATING
    ) {
      return err(
        new BusinessRuleError('This action is allowed only before voting')
      );
    }
    return ok(undefined);
  }

  private checkStoredPhase(): Result<void, ValidationError> {
    const {
      status,
      ballots,
      proposalIds,
      config,
      decidedBy,
      winningProposalId,
    } = this;
    const canEvaluate = proposalIds.length >= config.minProposalsBeforeVoting;
    const preVote =
      status === DecisionStatus.GATHERING_PROPOSALS ||
      status === DecisionStatus.EVALUATING;
    const reachedVoting =
      status === DecisionStatus.VOTING ||
      status === DecisionStatus.DECIDED ||
      ballots.length > 0;
    if (
      !isValidDecisionStatus(status) ||
      (status === DecisionStatus.GATHERING_PROPOSALS && canEvaluate) ||
      (status === DecisionStatus.EVALUATING && !canEvaluate) ||
      (preVote && ballots.length > 0) ||
      (reachedVoting &&
        (!canEvaluate ||
          (config.requireNoBlockingObjections &&
            this.hasOpenBlockingObjections())))
    ) {
      return invalidState('status');
    }
    if (status !== DecisionStatus.DECIDED) {
      if (winningProposalId !== null) return invalidState('winningProposalId');
      return decidedBy === null ? ok(undefined) : invalidState('decidedBy');
    }
    if (decidedBy === null) return invalidState('decidedBy');
    if (
      winningProposalId !== null &&
      !proposalIds.includes(winningProposalId)
    ) {
      return invalidState('winningProposalId');
    }
    return this.checkDecider(decidedBy).mapErr(
      (error) => new ValidationError(error.message, 'decidedBy')
    );
  }

  private checkAction(
    simulationId: SimulationId,
    target?: ProposalId
  ): Result<void, BusinessRuleError> {
    return this.checkPreVote().andThen(() => {
      if (simulationId !== this.id) {
        return err(
          new BusinessRuleError('Action belongs to a different decision')
        );
      }
      if (target !== undefined && !this.proposalIds.includes(target)) {
        return err(
          new BusinessRuleError(
            'Target proposal is not recorded in this decision'
          )
        );
      }
      return ok(undefined);
    });
  }

  private join(agentId: AgentId): Result<readonly AgentId[], ValidationError> {
    if (this.participantIds.includes(agentId)) return ok(this.participantIds);
    if (this.participantIds.length >= MAX_DECISION_PARTICIPANTS) {
      return limitError('participants', MAX_DECISION_PARTICIPANTS);
    }
    return ok(Object.freeze([...this.participantIds, agentId]));
  }

  private withContentChanges(changes: Partial<DecisionState>): UpdateResult {
    const next = this.withChanges(changes);
    const reserve = decisionCompletionReserve(
      next.participantIds.length,
      next.proposalIds.length,
      next.config.minProposalsBeforeVoting,
      next.config.requireNoBlockingObjections
        ? next.countOpenBlockingObjections()
        : 0
    );
    if (decisionContentBytes(next) + reserve > DECISION_RECORD_BYTE_BUDGET) {
      return err(
        new BusinessRuleError(
          'The decision is too large for more content. If ready, cast ballots and decide.'
        )
      );
    }
    return ok(next);
  }

  private withChanges({
    winningProposalId = this.winningProposalId,
    decidedBy = this.decidedBy,
    ...changes
  }: Partial<DecisionState>): DecisionSimulation {
    return new DecisionSimulation(
      this.id,
      this.topic,
      this.createdAt,
      this.config,
      changes.status ?? this.status,
      changes.participantIds ?? this.participantIds,
      changes.proposalIds ?? this.proposalIds,
      changes.evaluationIds ?? this.evaluationIds,
      changes.objections ?? this.objections,
      changes.resolutions ?? this.resolutions,
      changes.ballots ?? this.ballots,
      winningProposalId,
      decidedBy
    );
  }
}

function parseTopic(input: string): Result<string, ValidationError> {
  if (typeof input !== 'string' || hasControlChars(input)) {
    return err(
      new ValidationError(
        'Topic must be text without control characters',
        'topic'
      )
    );
  }
  const topic = input.trim();
  const valid =
    topic.length > 0 &&
    topic.length <= 2 * MAX_TOPIC_LENGTH &&
    Array.from(topic).length <= MAX_TOPIC_LENGTH;
  return valid
    ? ok(topic)
    : err(new ValidationError('Topic must have 1 to 500 characters', 'topic'));
}

function checkStoredSizes(
  input: DecisionState<CreateApprovalBallotParams>,
  config: DecisionSimulationConfig
): Result<void, ValidationError> {
  const limits = {
    proposals: [input.proposalIds.length, config.maxProposals],
    evaluations: [input.evaluationIds.length, MAX_DECISION_EVALUATIONS],
    objections: [input.objections.length, MAX_DECISION_OBJECTIONS],
    resolutions: [input.resolutions.length, input.objections.length],
    participants: [input.participantIds.length, MAX_DECISION_PARTICIPANTS],
    ballots: [input.ballots.length, input.participantIds.length],
  } satisfies Record<string, [number, number]>;
  for (const [field, [size, max]] of Object.entries(limits)) {
    if (size > max) return limitError(field, max);
  }
  return ok(undefined);
}

function checkStoredRecords(input: DecisionState<CreateApprovalBallotParams>) {
  const proposals = new Set(input.proposalIds);
  const participants = new Set(input.participantIds);
  if (proposals.size !== input.proposalIds.length)
    return invalidState('proposalIds');
  if (participants.size !== input.participantIds.length)
    return invalidState('participantIds');
  if (
    new Set(input.evaluationIds).size !== input.evaluationIds.length ||
    (input.evaluationIds.length > 0 && proposals.size === 0)
  ) {
    return invalidState('evaluationIds');
  }
  const objections = new Map(
    input.objections.map((entry) => [entry.objectionId, entry.agentId])
  );
  if (
    objections.size !== input.objections.length ||
    input.objections.some(({ proposalId }) => !proposals.has(proposalId))
  ) {
    return invalidState('objections');
  }
  const resolved = new Set<ObjectionId>();
  for (const { objectionId, agentId, note } of input.resolutions) {
    const normalized = normalizeDecisionText(note, 'note');
    if (
      resolved.has(objectionId) ||
      objections.get(objectionId) !== agentId ||
      normalized.isErr() ||
      normalized.value !== note
    ) {
      return invalidState('resolutions');
    }
    resolved.add(objectionId);
  }
  return ok({ proposals, participants });
}

function restoreBallots(
  entries: readonly CreateApprovalBallotParams[],
  refs: {
    proposals: ReadonlySet<ProposalId>;
    participants: ReadonlySet<AgentId>;
  }
) {
  const voters = new Set<AgentId>();
  const ballots: ApprovalBallot[] = [];
  for (const entry of entries) {
    const parsed = ApprovalBallot.create(entry);
    if (parsed.isErr()) return err(parsed.error);
    const { agentId, proposalIds } = parsed.value;
    if (
      voters.has(agentId) ||
      !refs.participants.has(agentId) ||
      proposalIds.some((id) => !refs.proposals.has(id))
    ) {
      return invalidState('ballots');
    }
    voters.add(agentId);
    ballots.push(parsed.value);
  }
  return ok(Object.freeze(ballots));
}

function invalidState(field: keyof DecisionState) {
  return err(new ValidationError(`Invalid stored decision ${field}`, field));
}

function limitError(field: string, limit: number) {
  return err(
    new ValidationError(`Decision can have at most ${limit} ${field}`, field)
  );
}

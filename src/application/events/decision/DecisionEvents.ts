import type { AgentId } from '../../../core/value-objects/AgentId';
import type { SimulationId } from '../../../core/value-objects/SimulationId';
import type { Timestamp } from '../../../core/value-objects/Timestamp';
import type {
  EvaluationId,
  ObjectionId,
  ProposalId,
} from '../../../simulations/decision/value-objects';
import type { DomainEvent, IEventBus } from '../../ports/IEventBus';
import type { ILogger } from '../../ports/ILogger';

interface DecisionEventOf<
  TType extends string,
  TData extends DomainEvent['data'],
> extends DomainEvent {
  readonly eventType: TType;
  readonly aggregateId: SimulationId;
  readonly timestamp: Timestamp;
  readonly data: Readonly<TData>;
}

export type DecisionEvent =
  | DecisionEventOf<'DecisionCreated', Record<string, never>>
  | DecisionEventOf<
      'DecisionProposalSubmitted',
      { proposalId: ProposalId; agentId: AgentId }
    >
  | DecisionEventOf<
      'DecisionEvaluationSubmitted',
      { evaluationId: EvaluationId; agentId: AgentId }
    >
  | DecisionEventOf<
      'DecisionObjectionRaised',
      { objectionId: ObjectionId; agentId: AgentId }
    >
  | DecisionEventOf<
      'DecisionObjectionResolved',
      { objectionId: ObjectionId; agentId: AgentId }
    >
  | DecisionEventOf<'DecisionApprovalVoteCast', { agentId: AgentId }>
  | DecisionEventOf<
      'DecisionFinalized',
      { winningProposalId: ProposalId | null; agentId: AgentId }
    >;

/** Call only after all required saves succeed. Publication is best effort. */
export async function publishAfterSave(
  event: DecisionEvent,
  eventBus: Pick<IEventBus, 'publish'>,
  logger: Pick<ILogger, 'warn'>
): Promise<void> {
  try {
    await eventBus.publish(event);
  } catch {
    try {
      logger.warn('Could not publish decision event', {
        eventType: event.eventType,
        aggregateId: event.aggregateId,
      });
    } catch {
      // The save is complete even if the warning also fails.
    }
  }
}

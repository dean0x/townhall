/**
 * ARCHITECTURE: Application layer command for rebuttals
 * Pattern: Command with relationship data
 * Rationale: Encapsulates rebuttal-specific requirements
 */

import type { AgentId } from '../../core/value-objects/AgentId';
import type {
  ArgumentId,
  ArgumentType,
  ArgumentContent,
  RebuttalType,
} from '../../simulations/debate';

export interface SubmitRebuttalCommand {
  readonly agentId: AgentId;
  readonly targetArgumentId: ArgumentId;
  readonly rebuttalType: RebuttalType;
  readonly type: ArgumentType;
  readonly content: ArgumentContent;
}

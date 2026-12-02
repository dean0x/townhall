/**
 * ARCHITECTURE: Application layer command for argument creation
 * Pattern: Command encapsulates all data needed for operation
 * Rationale: Type-safe operation parameters
 */

import type { AgentId } from '../../core/value-objects/AgentId';
import type { ArgumentType, ArgumentContent } from '../../simulations/debate';
import type { CitationId } from '../../core/value-objects/CitationId';

export interface CreateArgumentCommand {
  readonly agentId: AgentId;
  readonly type: ArgumentType;
  readonly content: ArgumentContent;
  readonly citationIds?: readonly CitationId[]; // Optional array of citation IDs
}

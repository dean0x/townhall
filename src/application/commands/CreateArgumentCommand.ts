/**
 * ARCHITECTURE: Application layer command for argument creation
 * Pattern: Command encapsulates all data needed for operation
 * Rationale: Type-safe operation parameters
 */

import type { AgentId } from '../../core/value-objects/AgentId';
import type { CitationId } from '../../core/value-objects/CitationId';
import type { ArgumentContent, ArgumentType } from '../../simulations/debate';

export interface CreateArgumentCommand {
  readonly agentId: AgentId;
  readonly type: ArgumentType;
  readonly content: ArgumentContent;
  readonly citationIds?: readonly CitationId[]; // Optional array of citation IDs
}

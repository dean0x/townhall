/**
 * Generic relationship mechanics for all simulation types.
 *
 * This module provides the shared foundation for relationships:
 * - IRelationship: Generic interface for action relationships
 * - IRelationshipValidator: Strategy pattern for validation
 * - IRelationshipBuilder: Interface for relationship building services
 * - RelationshipGraph: Pure graph operations (cycles, depth, queries)
 *
 * Simulation types define their own relationship types as string unions
 * (e.g., DebateRelationType = 'rebuts' | 'concedes_to' | 'supports').
 */

// Core relationship interface
export {
  type IRelationship,
  type SingleTargetRelationship,
  toRelationship,
  isRelationship,
} from './IRelationship';

// Validation interface
export {
  type IRelationshipValidator,
  type RelationshipValidationContext,
} from './IRelationshipValidator';

// Builder interface
export {
  type IRelationshipBuilder,
  type RelationshipBuilderConfig,
  DEFAULT_RELATIONSHIP_CONFIG,
} from './IRelationshipBuilder';

// Graph operations
export {
  RelationshipGraph,
  type RelationshipChain,
  type GraphStats,
  type AdjacencyIndex,
  MAX_GRAPH_DEPTH,
} from './RelationshipGraph';

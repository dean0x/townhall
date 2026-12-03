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
  isRelationship,
  type SingleTargetRelationship,
  toRelationship,
} from './IRelationship';
// Builder interface
export {
  DEFAULT_RELATIONSHIP_CONFIG,
  type IRelationshipBuilder,
  type RelationshipBuilderConfig,
} from './IRelationshipBuilder';
// Validation interface
export type {
  IRelationshipValidator,
  RelationshipValidationContext,
} from './IRelationshipValidator';

// Graph operations
export {
  type AdjacencyIndex,
  type GraphStats,
  MAX_GRAPH_DEPTH,
  type RelationshipChain,
  RelationshipGraph,
} from './RelationshipGraph';

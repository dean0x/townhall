/** Relationship types between decision actions. */
export const DECISION_RELATIONSHIP_TYPES = Object.freeze([
  'evaluates',
  'objects_to',
  'supersedes',
  'depends_on',
] as const);

export type DecisionRelationshipType =
  (typeof DECISION_RELATIONSHIP_TYPES)[number];

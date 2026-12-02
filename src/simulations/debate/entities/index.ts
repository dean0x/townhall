/**
 * Debate entities public exports
 */

export {
  ARGUMENT_ACTION_TYPE,
  Argument,
  type ArgumentContent,
  type ArgumentMetadata,
  type ArgumentStructure,
  type CreateArgumentParams,
  type DeductiveStructure,
  type EmpiricalStructure,
  type Evidence,
  type InductiveStructure,
} from './Argument';
export {
  CONCESSION_ACTION_TYPE,
  Concession,
  type ConcessionType,
  type CreateConcessionParams,
  VALID_CONCESSION_TYPES,
} from './Concession';
export {
  type CreateRebuttalParams,
  REBUTTAL_ACTION_TYPE,
  Rebuttal,
  type RebuttalType,
  VALID_REBUTTAL_TYPES,
} from './Rebuttal';

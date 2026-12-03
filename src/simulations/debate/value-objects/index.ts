/**
 * Debate value objects public exports
 */

export { type ArgumentId, ArgumentIdGenerator } from './ArgumentId';
export {
  ARGUMENT_TYPES,
  ArgumentType,
  getArgumentTypeDescription,
  isValidArgumentType,
  parseArgumentType,
} from './ArgumentType';
export {
  canTransitionTo,
  DEBATE_STATUSES,
  DebateStatus,
  getStatusDescription,
  isValidDebateStatus,
  parseDebateStatus,
} from './DebateStatus';

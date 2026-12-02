/**
 * Core simulation interfaces and registry.
 *
 * This module provides the generic foundation for all simulation types.
 * Concrete implementations live in src/simulations/<type>/
 */

// Type identification
export {
  type SimulationType,
  type SimulationTypeName,
  SimulationTypeFactory,
} from './SimulationType';

// Core interfaces
export { type ISimulation, type SimulationSummary } from './ISimulation';
export {
  type IAction,
  type ActionId,
  type ActionSummary,
  isAction,
} from './IAction';
export {
  type ISimulationTypeConfig,
  type SimulationCreateParams,
  type SimulationTypeInfo,
} from './ISimulationConfig';

// Registry
export { SimulationTypeRegistry } from './SimulationTypeRegistry';

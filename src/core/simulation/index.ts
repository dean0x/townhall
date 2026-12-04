/**
 * Core simulation interfaces and registry.
 *
 * This module provides the generic foundation for all simulation types.
 * Concrete implementations live in src/simulations/<type>/
 */

export {
  type ActionId,
  ActionIdFactory,
  type ActionSummary,
  type IAction,
  isAction,
} from './IAction';

// Core interfaces
export type { ISimulation, SimulationSummary } from './ISimulation';
export type {
  ISimulationTypeConfig,
  SimulationCreateParams,
  SimulationTypeInfo,
} from './ISimulationConfig';
// Type identification
export {
  type SimulationType,
  SimulationTypeFactory,
  type SimulationTypeName,
} from './SimulationType';

// Registry
export {
  createSimulationTypeRegistry,
  type SimulationTypeRegistry,
} from './SimulationTypeRegistry';

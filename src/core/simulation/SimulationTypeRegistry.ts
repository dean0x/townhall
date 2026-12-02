/**
 * ARCHITECTURE: Central registry for simulation type registration
 * Pattern: Service Locator with static registration
 * Rationale: Single point where all simulation types are known
 *
 * IMPORTANT: This is the ONLY place in core/ that imports from simulations/
 * All other core/ code works with interfaces, not concrete types.
 */

import { ValidationError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import type { SimulationTypeInfo } from './ISimulationConfig';
import type { SimulationType } from './SimulationType';

/**
 * Registry for simulation types.
 *
 * Simulation types register themselves at startup, providing metadata
 * and factory functions. The registry enables:
 * - Looking up simulation type info by type identifier
 * - Listing all available simulation types
 * - Validating simulation type identifiers
 *
 * @example
 * ```typescript
 * // Registration (done once at startup in simulations/)
 * SimulationTypeRegistry.register({
 *   type: SimulationTypeFactory.DEBATE,
 *   name: 'Debate',
 *   description: 'Structured argumentation',
 *   actionTypes: ['argument', 'rebuttal', 'concession'],
 * });
 *
 * // Usage
 * const info = SimulationTypeRegistry.get('debate');
 * const allTypes = SimulationTypeRegistry.getAll();
 * ```
 */
export class SimulationTypeRegistry {
  private static readonly types = new Map<string, SimulationTypeInfo>();

  /**
   * Register a simulation type.
   * Called during application startup by each simulation module.
   *
   * ARCHITECTURE NOTE: This method intentionally throws instead of returning Result.
   * Rationale: Registration happens at startup, not during business operations.
   * Double-registration is a programmer error (misconfiguration), not a runtime
   * condition. Fail-fast behavior catches configuration bugs immediately.
   * See ADR-001 for the static registry design decision.
   *
   * @throws Error if type is already registered (prevents double registration)
   */
  static register(config: SimulationTypeInfo): void {
    const typeKey = String(config.type);
    if (SimulationTypeRegistry.types.has(typeKey)) {
      throw new Error(`Simulation type '${typeKey}' is already registered`);
    }
    SimulationTypeRegistry.types.set(typeKey, config);
  }

  /**
   * Get simulation type info by type identifier.
   *
   * @returns Result with type info or error if not found
   */
  static get(
    type: SimulationType | string
  ): Result<SimulationTypeInfo, ValidationError> {
    const typeKey = String(type);
    const info = SimulationTypeRegistry.types.get(typeKey);
    if (!info) {
      return err(new ValidationError(`Unknown simulation type: '${typeKey}'`));
    }
    return ok(info);
  }

  /**
   * Check if a simulation type is registered.
   */
  static has(type: SimulationType | string): boolean {
    return SimulationTypeRegistry.types.has(String(type));
  }

  /**
   * Get all registered simulation types.
   */
  static getAll(): readonly SimulationTypeInfo[] {
    return Array.from(SimulationTypeRegistry.types.values());
  }

  /**
   * Get all registered type identifiers.
   */
  static getTypeNames(): readonly string[] {
    return Array.from(SimulationTypeRegistry.types.keys());
  }

  /**
   * Clear all registrations.
   * Primarily for testing - allows resetting registry state.
   */
  static clear(): void {
    SimulationTypeRegistry.types.clear();
  }

  /**
   * Get count of registered types.
   */
  static get count(): number {
    return SimulationTypeRegistry.types.size;
  }
}

import { ConflictError, ValidationError } from '../../shared/errors';
import { err, ok, type Result } from '../../shared/result';
import type { SimulationTypeInfo } from './ISimulationConfig';
import type { SimulationType } from './SimulationType';

export type SimulationTypeRegistry = ReturnType<
  typeof createSimulationTypeRegistry
>;

/**
 * Create an empty registry with its own state.
 * Callers supply type metadata. The registry does not import concrete simulations.
 */
export function createSimulationTypeRegistry() {
  const types = new Map<string, SimulationTypeInfo>();

  return Object.freeze({
    register(config: SimulationTypeInfo): Result<void, ConflictError> {
      const type = config.type;
      if (types.has(type)) {
        return err(
          new ConflictError(`Simulation type '${type}' is already registered`)
        );
      }
      types.set(
        type,
        Object.freeze({
          type,
          name: config.name,
          description: config.description,
          actionTypes: Object.freeze([...config.actionTypes]),
        })
      );
      return ok(undefined);
    },

    get(
      type: SimulationType | string
    ): Result<SimulationTypeInfo, ValidationError> {
      const typeKey = String(type);
      const info = types.get(typeKey);
      if (!info) {
        return err(
          new ValidationError(`Unknown simulation type: '${typeKey}'`)
        );
      }
      return ok(info);
    },

    has(type: SimulationType | string): boolean {
      return types.has(String(type));
    },

    getAll(): readonly SimulationTypeInfo[] {
      return Array.from(types.values());
    },

    getTypeNames(): readonly string[] {
      return Array.from(types.keys());
    },

    get count(): number {
      return types.size;
    },
  });
}

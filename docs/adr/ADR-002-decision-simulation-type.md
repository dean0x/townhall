# ADR-002: Decision Simulation Type

**Status**: Accepted
**Date**: 2026-12-04
**Deciders**: Project maintainers
**Related Issues**: #44

## Context

[ADR-001](ADR-001-simulation-type-registration.md) sets the rules for separate simulation types and a static registry. The decision type adds a second set of metadata to the registry.

The debate repository uses `refs/HEAD` to identify the active simulation. `InitializeDebateHandler` saves a new debate and makes it active.

The application layer has folders for commands, queries, and handlers. The decision type needs a place for its use cases. The current files do not need to move.

## Decision

### 1. Registry Instance

Create one registry per `configureContainer()` call in the composition root, `src/interfaces/cli/container-config.ts`. `createSimulationTypeRegistry()` gives each instance a private map. The registry has no module-level state.

The composition root calls `registerDebateSimulationType` and `registerDecisionSimulationType` explicitly. Each `register.ts` module exports a function. Neither module has an import side effect.

`register` returns `Result<void, ConflictError>`. If the type already exists, it returns a conflict and keeps the first entry.

This excerpt from `configureContainer()` shows the current pattern. The composition root checks each result and stops on error. It binds the registry to `Tokens.SimulationTypeRegistry` only after both calls succeed.

```typescript
const registry = createSimulationTypeRegistry();
for (const register of [
  registerDebateSimulationType,
  registerDecisionSimulationType,
]) {
  const result = register(registry);
  if (result.isErr()) {
    resolve(Tokens.Logger).error(
      'Simulation type registration failed',
      result.error
    );
    throw result.error;
  }
}
container.register(Tokens.SimulationTypeRegistry.symbol, {
  useValue: registry,
});
```

### 2. One Shared HEAD

Use one `refs/HEAD` per repository for all simulation types. Save the new simulation before you update HEAD. After the update succeeds, the new simulation becomes active. The previous simulation stays in storage.

HEAD holds one lowercase SHA-256 ID. The reader accepts whitespace around the ID and a maximum file size of 1 KiB. A checkout replaces the complete reference. To clear HEAD, pass the expected ID. The clear leaves HEAD unchanged if the ID differs. A missing reference or record returns `NotFoundError` on lookup. An invalid reference or record returns `StorageError`.

If a type-specific lookup finds a different simulation type, return `SimulationTypeMismatchError` with `expectedType` and `actualType`. Both repository interfaces declare this error for `findById` and `getActive`. The debate file repository rejects decision records.

### 3. Typed Stored Simulations

Use an explicit `type` field in stored simulation records. The debate writer sets `type` to `debate`. A record with no `type` field uses the debate format. The stored decision has no debate fields. An older Townhall cannot read it as a debate.

Store decision records through `ObjectStorage` in `proposals`, `evaluations`, and `objections`. Use exclusive writes for these records. Recompute each record ID on load and reject a mismatch. Read records in batches of 32. A save does not replace a stored decision with status `decided` or `abandoned`.

### 4. Decision Use Cases

Put decision commands, queries, and handlers in `decision/` subfolders in `src/application/`. Keep other use cases in their current locations.

## Architecture

### Directory Structure

The decision use cases will use this layout. This step does not add these folders.

```text
src/application/
├── commands/decision/
├── queries/decision/
└── handlers/decision/
```

### Current Limits

- No production code reads the registry. The two register functions add metadata. The composition root creates and binds the instance, but no production code resolves the token.
- Only code can select `tieBreaker: most_evaluations` through `DecisionVotingRules`. The CLI has no option for it. The default is `first_proposed`.

## Boundary Rules

The core registry does not import concrete simulation types. The composition root imports both register functions. Each register function gets metadata from its own simulation module.

## Consequences

### Positive

- Each registry instance starts empty and does not share state with other instances.
- One active reference preserves the debate model. The typed error tells callers which type they expected and which type the lookup found.
- An explicit type field lets a repository check the type before it loads the simulation.
- The `decision/` subfolders group decision files by role and keep the current application structure.

### Negative

- The composition root must call a register function for each new type.
- Debate and decision cannot both be active in one repository.
- The storage change must account for debate records that have no type field.
- Each `decision/` subfolder adds one level to the file path.

## Alternatives Considered

### 1. One Module-Level Registry

Reject a shared registry with automatic registration on import. It makes state depend on import order and lets callers affect each other.

### 2. A Separate HEAD for Each Type

Reject separate active references. They permit more than one active simulation in a repository.

### 3. Infer the Type From Record Fields

Do not use record shape as the type test. That would make the type test depend on fields that can change. Step S35 completes the storage decision.

### 4. Flat Application Folders

Reject a flat layout for new decision use cases. It would make decision files harder to find in each folder.

## Implementation Plan

1. Use the registry instance and explicit register functions in the composition root.
2. Apply the shared HEAD rule and the typed error in the repository implementations.
3. Complete the typed stored simulations section at step S35.
4. Add decision use cases in the application subfolders.

## References

- [ADR-001: Simulation Type Registration and Shared Utilities](ADR-001-simulation-type-registration.md)
- `src/core/simulation/SimulationTypeRegistry.ts`
- `src/interfaces/cli/container-config.ts`
- `src/infrastructure/storage/FileSimulationRepository.ts`
- `src/simulations/decision/repositories/IDecisionRepository.ts`
- `src/simulations/decision/value-objects/DecisionVotingRules.ts`
- `src/shared/errors.ts`

# Townhall Architecture Guide

## Overview

Townhall follows **Hexagonal Architecture** (Ports & Adapters) with **CQRS** (Command Query Responsibility Segregation) pattern. This ensures clean separation of concerns, testability, and maintainability.

## Architecture Principles

1. **Dependency Rule**: Dependencies point inward. Core does not import concrete simulation types or outer layers.
2. **Immutability**: All entities are immutable with factory methods
3. **Result Types**: No exceptions in business logic, use Result<T,E>
4. **Content-Addressed**: Use SHA-256 IDs for stored objects. An active simulation keeps its ID across saves.
5. **CQRS**: `CommandBus` and `QueryBus` route requests to handlers. Some CLI reads use the catalog or a repository directly.
6. **Dependency Injection**: IoC via TSyringe

## Layer Architecture

```
┌─────────────────────────────────────┐
│         Interfaces Layer            │
│            (CLI adapter)             │
├─────────────────────────────────────┤
│       Application Layer             │
│  (Use Cases, Handlers, Commands)   │
├─────────────────────────────────────┤
│          Core Layer                 │
│  (Entities, Value Objects, Ports)  │
├─────────────────────────────────────┤
│     Infrastructure Layer           │
│  (Storage, Events, External APIs)  │
└─────────────────────────────────────┘
```

### Dependency Flow

```text
Interfaces → Application → Simulations → Core
Interfaces → Infrastructure → Simulations
Application → Core
Infrastructure → Application ports and Core
```

### Simulation Types

Townhall implements two types. Each type has its own module under `src/simulations/`.

| Type | Module | Actions and votes |
|------|--------|-------------------|
| Debate | `src/simulations/debate/` | Arguments, rebuttals, concessions, and votes to close the debate |
| Decision | `src/simulations/decision/` | Proposals, evaluations, objections, objection resolutions, and approval ballots |

Both types implement `ISimulation`. Each type defines its own phases, entities, and validation rules.
Neither simulation module imports the other. Core defines the shared interfaces and does not import either type.
The types use shared code from `core/voting/` and `core/relationships/` without a common base class.
See [ADR-002](adr/ADR-002-decision-simulation-type.md) for the current design.
See [ADR-001](adr/ADR-001-simulation-type-registration.md) for the original decision.

A decision accepts proposals, evaluations, and objections before the vote. Agents can approve one or more proposals in one ballot.
The first `approve` can start the vote after the decision reaches the proposal minimum.
By default, open blockers prevent this step.
`decide` counts the ballots and saves the result. If no proposal qualifies, the CLI prints `No decision`.

## Core Layer

Core holds domain logic and shared contracts. It does not depend on concrete simulations, outer layers, or I/O adapters.

### Entities

`src/core/entities/Agent.ts` defines an immutable agent for both types.
Each simulation module owns its action entities. For example, `Argument` belongs to debate and `Proposal` belongs to decision.

### Value Objects

Use `createContentIdFactory` from `src/shared/contentId.ts` for new branded content IDs.
For example, `ProposalIdGenerator.fromHash` accepts a lowercase SHA-256 hash and returns a `Result`.

```typescript
// src/simulations/decision/value-objects/ProposalId.ts
export type ProposalId = Brand<string, 'ProposalId'>;
export const ProposalIdGenerator = createContentIdFactory('ProposalId');
```

### Repository Interfaces

Shared contracts such as `IAgentRepository` and `ISimulationCatalog` live in `src/core/repositories/`.
Each simulation module defines its own repository contracts. For example, debate defines `IArgumentRepository` and decision defines `IDecisionRepository`.
The infrastructure layer implements these contracts.

### Domain Services

Core supplies `GenericVoteCalculator` and `RelationshipGraph` for both types.
Debate uses `CloseVote`. The decision vote calculator adapts `ApprovalBallot` to the shared calculator for each proposal.
Each simulation module supplies its own validation rules. For example, `ArgumentValidator` checks debate arguments and `DecisionRelationshipValidator` checks decision relationships.

## Application Layer

Orchestrates use cases by coordinating domain objects.

### Commands & Queries

Commands and queries carry use case inputs. For example, `CreateArgumentCommand` carries the agent ID, argument type, content, and optional citation IDs.
Decision use cases use `decision/` subfolders in `src/application/`:

```text
src/application/
├── commands/decision/
├── queries/decision/
├── handlers/decision/
└── events/decision/
```

### Handlers

Handlers process commands and queries. They receive repository contracts and other ports through dependency injection.
`CreateArgumentHandler` loads the active debate, creates an `Argument`, and saves it through `IArgumentRepository`.
`CreateDecisionHandler` creates and saves a decision before it makes the decision active.

### Command/Query Bus

`CommandBus` and `QueryBus` send requests to handlers by name. If no handler exists for a request, the bus returns an error.

## Infrastructure Layer

Implements core interfaces with external concerns.

### Storage Implementation

`src/infrastructure/storage/ObjectStorage.ts` reads and writes JSON objects. It uses an explicit ID if one is available.
If no ID is available, it computes a SHA-256 hash of the serialized data.

### Repository Implementations

- `FileArgumentRepository` and `FileSimulationRepository` store debate data.
- `FileDecisionRepository` stores the decision aggregate.
- `FileDecisionRecordRepository` stores proposals, evaluations, and objections. The handlers load these records by their IDs from the aggregate.
- The two decision repositories live in `src/infrastructure/storage/decision/`.
- `FileSimulationCatalog` lists and switches simulations of either type. It reads simulation summaries from the stored records.

### Domain Events

`InMemoryEventBus` implements `IEventBus`. It keeps a set of handlers for each event type.
`publish` returns `Promise<void>`. It waits for all handlers for that type. The CLI registers no subscribers.

## Interfaces Layer

The CLI adapter translates external input to application requests and formats the results.

### CLI Adapter

`TownhallCLI.ts` registers commands with Commander. The command files share one flat directory:

```text
src/interfaces/cli/
├── base/                 # Shared command base classes
├── commands/             # All commands, one file per command
├── output/               # Output escape helpers
├── TownhallCLI.ts
└── container-config.ts   # Composition root
```

- Start a debate with `townhall debate <topic>`.
- Start a decision with `townhall decision <topic>`.
- Use `propose`, `evaluate`, `object`, `resolve`, `approve`, and `decide` to act on a decision.
- Use `status` and `log` to inspect the active simulation. Use `list` and `checkout` for stored simulations of either type.

See [CLI Usage](cli-usage.md) for options and examples.

### Dependency Injection Setup

The composition root, `src/interfaces/cli/container-config.ts`, is the only place that imports all simulation types.
Each call to `configureContainer()` creates one registry instance with `createSimulationTypeRegistry()`.
It calls `registerDebateSimulationType` and `registerDecisionSimulationType` explicitly.
Each function adds metadata from its own module and has no side effect on import.

The core registry does not import concrete simulation types. It keeps a private map for each instance.
The composition root binds the registry to `Tokens.SimulationTypeRegistry` after both calls succeed.
The CLI does not use the registry to dispatch commands. The composition root binds repositories, handlers, and buses separately.

## Data Flow Examples

### Creating an Argument

```
CLI Input
    ↓
ArgumentCommand (Interface Layer)
    ↓
CreateArgumentCommand (Application Layer)
    ↓
CommandBus.execute()
    ↓
CreateArgumentHandler.handle()
    ↓
IDebateRepository.getActive()
    ↓
Argument.create() (Debate Module)
    ↓
FileArgumentRepository.save()
    ↓
ObjectStorage.store() (Infrastructure Layer)
    ↓
Filesystem
```

### Querying Debate History

```
townhall log (active debate)
    ↓
LogCommand gets the active summary from ISimulationCatalog
    ↓
QueryBus.execute(GetDebateHistoryQuery with the debate ID)
    ↓
GetDebateHistoryHandler loads the debate and its arguments
    ↓
LogCommand formats the result
```

### Querying Decision History

If the active type is `decision`, `LogCommand` sends `GetDecisionLogQuery` with the decision ID.
The handler loads proposals, evaluations, and objections by the IDs that the decision stores.

## Storage Structure

The tree shows the stored files for both types. The store creates some directories only when it first writes data to them.

```text
.townhall/
├── objects/
│   ├── arguments/        # Arguments, rebuttals, and concessions
│   ├── citations/
│   ├── simulations/      # Debate and decision aggregates
│   ├── proposals/        # Decision records
│   ├── evaluations/      # Decision records
│   └── objections/       # Decision records
├── refs/
│   └── HEAD              # One active simulation ID for both types
└── agents/
    └── *.md              # Agent definition files
```

### Active Simulation Reference

`ActiveSimulationRef` manages `.townhall/refs/HEAD`. The file holds one lowercase SHA-256 ID.
Both types share this reference, so only one simulation can be active in a repository.
The creation handler saves the new simulation before it switches HEAD. The previous simulation stays in storage.
`checkout` checks the target through `FileSimulationCatalog` before it replaces HEAD.
After `decide` saves the result, it tries to clear HEAD only if HEAD still holds that decision's ID.

When a type-specific repository finds the other type, it returns `SimulationTypeMismatchError` with the expected and actual types.

### Content Addressing

Object files use the path `objects/<type>/<id>.json`. Simulation saves update the aggregate under the same ID.
The stored simulation has a `type` field of `debate` or `decision`. A record with no `type` uses the debate format.
Decision proposal, evaluation, and objection records use content IDs and exclusive writes. The repository checks each record's ID on load.
See [ADR-002](adr/ADR-002-decision-simulation-type.md) for the reference and storage rules.

## Error Handling

### Result Types

Use `Result<T, E>` for operations that can fail. `src/shared/result.ts` exports `Result`, `ok`, and `err` from `neverthrow`.
Check `isErr()` before you use the value. For example, the debate handler treats a missing debate and a type mismatch differently.

### Error Types

`src/shared/errors.ts` defines `DomainError` and its subclasses. Each error has a code and a message.
`CreateArgumentHandler` returns a `ValidationError` if `getActive()` returns `NotFoundError`.
If the active simulation is a decision, it returns `SimulationTypeMismatchError` unchanged.

## Testing Strategy

### Import Boundaries

`tests/architecture/boundaries.test.ts` checks imports and re-exports. Core cannot import simulation modules or outer layers. The registry has no exception.
Application code cannot import infrastructure or interfaces. Neither simulation module can import the other.
The decision folders in application and storage cannot import `simulations/debate/`.

### Test Pyramid

```
         E2E (10%)
        /        \
   Integration (20%)
   /              \
Unit Tests (70%)
```

### Unit Tests

Test shared domain logic in `tests/unit/core/` and type-specific logic in `tests/unit/simulations/`.
The core tests use both types to check voting rules, vote calculation, and graph operations.

### Integration Tests

Test storage adapters with real files under `tests/integration/infrastructure/`.
`tests/integration/multi-simulation.test.ts` checks that actions reach the correct simulation after checkout.
It also checks that both types refuse actions for the other type.

### Contract Tests

`tests/contract/command-contracts.test.ts` checks the registry and command and query routes.
For example, it creates a decision through the command bus and reads it through the query bus.

## Performance Considerations

### Optimization Points

1. **Object Lookup**: Use the object type and ID to get its file path.
2. **Decision Record Reads**: Read only the IDs in the aggregate, in batches of up to 32.

### Read Counts

`tests/integration/decision-read-count.test.ts` checks the number of storage reads, not elapsed time.
For example, with 150 proposals and 50 ballots, `decide` reads each listed proposal once.

## Security Considerations

### Input Validation

The CLI and storage adapters use Zod schemas for structured input.
`ObjectStorage` checks the object type and supplied ID format, and checks that the resolved file path is inside the storage root.
Simulation modules also check their own action and state rules.

### Agent Isolation

The agent ID identifies a local agent record. It does not authenticate the caller.

### Write-once decision records

The decision record repository does not replace existing proposals, evaluations, or objections.
The simulation aggregate is a separate record that can change.

## Future Extensions

### Planned Interfaces

- REST API (Phase 2)
- MCP Protocol (Phase 2)
- SDK Package (Phase 3)
- Web UI (Phase 4)

### Scalability Path

- Database backend option
- Distributed storage
- Real-time subscriptions

## Development Guidelines

### Adding New Commands

1. Define the command in `src/application/commands/`. For a decision command, use the `decision/` subfolder.
2. Create the handler in `src/application/handlers/`. For a decision handler, use the `decision/` subfolder.
3. Bind the handler in `src/interfaces/cli/container-config.ts`.
4. Add the CLI adapter in the flat `src/interfaces/cli/commands/` folder.
5. Register the CLI command in `TownhallCLI.ts`.
6. Write contract tests.

### Adding New Entities

1. Put shared entities, value objects, and repository interfaces in the respective `src/core/` folders.
2. Put type-specific equivalents in the respective folders under `src/simulations/<type>/`.
3. Implement the repository in `src/infrastructure/storage/`.
4. Write unit tests.

### Adding a New Simulation Type

1. Create `src/simulations/<type>/`.
2. Implement `ISimulation`.
3. Create a config that implements `ISimulationTypeConfig`.
4. Define type-specific entities in `entities/`.
5. Add `register<Type>SimulationType(registry)` in `register.ts`.
6. Call the register function in `src/interfaces/cli/container-config.ts`.
7. Add CLI commands in the flat `src/interfaces/cli/commands/` folder.

### Code Style

- Immutable by default
- Factory methods over constructors
- Result types over exceptions
- Dependency injection over direct instantiation
- Pure functions in core layer
# Townhall Project - Engineering Instructions

## CRITICAL: READ THIS FIRST

This codebase uses **Hexagonal Architecture with CQRS**. Every line of code you write MUST follow these rules or it will be rejected.

## Architecture Enforcement Rules

### Layer Dependencies (NEVER VIOLATE)

```
Interfaces → Application → Simulations → Core
Interfaces → Infrastructure → Simulations
Application → Core
Infrastructure → Application ports and Core
```

- **Core** depends only on `shared/` (pure business logic and shared contracts)
- **Simulations** depend only on Core and `shared/` (type-specific entities, value objects, rules and repository contracts)
- **Application** depends on Simulations and Core, NEVER on Infrastructure or Interfaces
- **Infrastructure** implements Core, Simulation and Application interfaces
- **Interfaces** orchestrate Application commands/queries

**VIOLATIONS THAT WILL BE REJECTED:**
```typescript
// ❌ WRONG: Core importing infrastructure
import { FileStorage } from '../../infrastructure/storage'

// ❌ WRONG: Core knowing about CLI
class Argument {
  toCliOutput(): string { } // Core should never know about CLI
}

// ❌ WRONG: Application doing I/O directly
class CreateArgumentHandler {
  fs.writeFileSync(...) // Handlers MUST use repositories
}
```

## Code Structure Rules

### 1. Result Types EVERYWHERE

**NEVER throw exceptions in business logic:**

```typescript
// ❌ WRONG
async save(arg: Argument): Promise<ArgumentId> {
  if (!arg.isValid()) {
    throw new Error("Invalid argument") // NEVER throw
  }
}

// ✅ CORRECT
async save(arg: Argument): Promise<Result<ArgumentId, ValidationError>> {
  if (!arg.isValid()) {
    return err(new ValidationError("Invalid argument"))
  }
  return ok(arg.id)
}
```

### 2. Dependency Injection ALWAYS

**NEVER create dependencies inside classes:**

```typescript
// ❌ WRONG
class ArgumentService {
  private storage = new FileStorage() // NEVER instantiate directly
}

// ✅ CORRECT
class ArgumentService {
  constructor(
    @inject('ArgumentRepository') private storage: IArgumentRepository
  ) {}
}
```

### 3. Commands/Queries for ALL Operations

**NEVER add business methods to interfaces:**

```typescript
// ❌ WRONG: Business logic in CLI
class ArgumentCommand {
  validatePremises(premises: string[]) { } // NO business logic here
}

// ✅ CORRECT: Use command + handler
const command = new CreateArgumentCommand(...)
const result = await commandBus.execute(command)
```

### 4. Pure Domain Entities

**Domain entities MUST be immutable and framework-agnostic:**

```typescript
// ✅ CORRECT Domain Entity
export class Argument {
  private constructor(
    public readonly id: ArgumentId,
    public readonly content: string
  ) {}

  // Factory method, not constructor
  static create(params: CreateParams): Argument { }

  // Return new instance, never mutate
  withCitation(citation: Citation): Argument {
    return new Argument(this.id, this.content, [...this.citations, citation])
  }
}
```

**NEVER add these to domain entities:**
- Database decorators (`@Entity`, `@Column`)
- Serialization methods (`toJSON`, `toDTO`)
- Framework-specific code (`express.Request`)
- I/O operations (file/network access)

### 5. Repository Interfaces in Core or the Simulation Module

**Define shared interfaces in Core and type-specific interfaces in the simulation module. Implement them in Infrastructure:**

```typescript
// src/simulations/debate/repositories/IArgumentRepository.ts
export interface IArgumentRepository {
  save(arg: Argument): Promise<Result<ArgumentId, StorageError>>
  findById(id: ArgumentId): Promise<Result<Argument, NotFoundError>>
}

// src/infrastructure/storage/FileArgumentRepository.ts
@injectable()
export class FileArgumentRepository implements IArgumentRepository {
  // Implementation details here
}
```

## File Organization Rules

### STRICT Directory Structure

```
src/
├── core/                 # Business logic ONLY
│   ├── entities/        # Domain entities (Agent - simulation-agnostic)
│   ├── value-objects/   # Immutable values (AgentId, Timestamp)
│   ├── repositories/    # Interface definitions ONLY
│   ├── services/        # Domain services (pure logic)
│   ├── simulation/      # Generic simulation interfaces (ISimulation, IAction)
│   ├── voting/          # SHARED: Generic voting mechanics
│   └── relationships/   # SHARED: Generic relationship graph
│
├── simulations/          # SIMULATION TYPES (self-contained)
│   ├── debate/          # Debate simulation
│   │   ├── entities/   # Argument, Rebuttal, Concession
│   │   ├── repositories/
│   │   ├── services/
│   │   ├── value-objects/
│   │   ├── DebateSimulation.ts
│   │   ├── DebateConfig.ts
│   │   ├── register.ts
│   │   └── index.ts
│   └── decision/        # Decision simulation
│       ├── entities/   # Proposal, Evaluation, Objection
│       ├── repositories/
│       ├── services/
│       ├── value-objects/
│       ├── DecisionSimulation.ts
│       ├── DecisionConfig.ts
│       ├── register.ts
│       └── index.ts
│
├── application/         # Use case orchestration
│   ├── commands/       # Command definitions
│   ├── queries/        # Query definitions
│   ├── handlers/       # Command/Query handlers
│   ├── events/         # Domain events
│   └── ports/          # Application-level interfaces
│
├── infrastructure/      # External world
│   ├── storage/        # Repository implementations
│   ├── events/         # Event bus implementation
│   └── logging/        # Logger implementation
│
├── interfaces/          # User-facing adapters
│   ├── cli/           # CLI adapter
│   │   ├── base/      # Shared command base classes
│   │   ├── commands/  # All commands, flat (one file per command)
│   │   ├── output/    # Output escape helpers
│   │   └── container-config.ts # Composition root
│   ├── api/           # REST routes
│   ├── mcp/           # MCP tools
│   └── sdk/           # Public SDK
│
└── shared/             # Cross-cutting (Result, types)
```

**NEVER put files in wrong directories:**
- No storage code outside `infrastructure/`
- No business logic outside `core/` and `simulations/<type>/`
- No HTTP/CLI code outside `interfaces/`
- No simulation-specific domain code (entities, value objects, rules, repository contracts) outside `simulations/<type>/`
- Handlers and storage for one type stay in their layer. Decision code there goes in a `decision/` subfolder.

## Simulation Type Architecture (ADR-001)

> **Reference**: See `docs/adr/ADR-001-simulation-type-registration.md` and `docs/adr/ADR-002-decision-simulation-type.md` for full context

### Decision: Static Registry with Composition

Simulation types (debate, decision, brainstorm) are **self-contained modules** that:
1. Live in `simulations/<type>/`
2. Register explicitly in the registry that the composition root creates
3. **Compose** shared utilities from `core/` (not inherit)

### Boundary Rules (CRITICAL)

#### Rule 1: No Cross-Simulation Imports

Simulation types MUST NOT import from each other:

```typescript
// ❌ NEVER: debate/ importing from decision/
import { Proposal } from '../decision/entities/Proposal';

// ❌ NEVER: decision/ importing from debate/
import { Argument } from '../debate/entities/Argument';

// ✅ OK: Both import from core/
import { IAction } from '../../core/simulation/IAction';
import { IVotingMechanism } from '../../core/voting/IVotingMechanism';
```

#### Rule 2: Core Knows Nothing About Specific Simulations

```typescript
// ❌ NEVER: core/ importing from simulations/
import { Argument } from '../../simulations/debate/entities/Argument';
import { DebateSimulation } from '../../simulations/debate/DebateSimulation';

// ✅ OK: core/ defines interfaces that simulations implement
export interface ISimulation<TConfig, TStatus> { ... }
export interface IAction { ... }
```

#### Rule 3: The Composition Root is the Only Cross-Boundary Point

The composition root `src/interfaces/cli/container-config.ts` is the **ONLY** place that imports all simulation types. It creates one registry with `createSimulationTypeRegistry()` and registers each type explicitly:

```typescript
// src/interfaces/cli/container-config.ts
// This is the ONLY file that knows about all simulation types
import { registerDebateSimulationType } from '../../simulations/debate/register';
import { registerDecisionSimulationType } from '../../simulations/decision/register';

const registry = createSimulationTypeRegistry();
for (const register of [registerDebateSimulationType, registerDecisionSimulationType]) {
  const result = register(registry);
  // handle result.isErr()
}
```

#### Rule 4: Shared Utilities Use Generics

Shared code in `core/voting/` and `core/relationships/` works through generics:

```typescript
// ✅ CORRECT: Generic over ballot type (src/core/voting/VoteCalculator.ts)
class GenericVoteCalculator {
  calculateStatus<TBallot extends BinaryBallot>(
    ballots: readonly TBallot[],
    participantIds: readonly AgentId[],
    rules: VotingRules
  ): VoteStatus;
}

// Debate composes it with CloseVote (src/simulations/debate/services/VoteCalculator.ts)
this.genericCalculator = new GenericVoteCalculator();

// Decision adapts each ApprovalBallot to a yes/no BinaryBallot per proposal
// (src/simulations/decision/services/VoteCalculator.ts)
new DecisionVoteCalculator(new GenericVoteCalculator());
```

### What's Shared vs Simulation-Specific

| Component | Location | Shared? |
|-----------|----------|---------|
| Voting mechanics | `core/voting/` | Yes - generic over ballot type |
| Relationship graph | `core/relationships/` | Yes - generic over relationship type |
| Agent entity | `core/entities/` | Yes - agents are simulation-agnostic |
| Phases/Rounds | `simulations/<type>/` | No - semantics vary too much |
| Domain entities | `simulations/<type>/entities/` | No - Argument, Proposal, Idea are type-specific |
| Validation rules | `simulations/<type>/` | No - each type has own rules |

### Adding a New Simulation Type

1. Create `src/simulations/<type>/` directory
2. Implement `ISimulation` interface
3. Create config implementing `ISimulationTypeConfig`
4. Define type-specific entities in `entities/`
5. Add `register.ts` with a `register<Type>SimulationType(registry)` function, and call it in `src/interfaces/cli/container-config.ts`
6. Add CLI commands in the flat `interfaces/cli/commands/` folder

### Violations That Will Be Rejected

```typescript
// ❌ Importing between simulation types
import { Rebuttal } from '../debate/entities/Rebuttal';

// ❌ Core depending on simulation
import { DebatePhase } from '../../simulations/debate/DebatePhase';

// ❌ Shared utility knowing about specific types
class VoteCalculator {
  calculateDebateConsensus(...) // NO! Must be generic
}

// ❌ Simulation-specific code in core/
// File: src/core/entities/Argument.ts  // WRONG LOCATION
// Should be: src/simulations/debate/entities/Argument.ts
```

## Implementation Checklist

### For EVERY New Feature

1. **Start with Core Domain**
   - [ ] Define domain entity/value object
   - [ ] Define repository interface
   - [ ] Write domain service if needed
   - [ ] NO dependencies, NO I/O, NO frameworks

2. **Create Application Layer**
   - [ ] Define Command/Query class
   - [ ] Create Handler class
   - [ ] Inject repository interfaces
   - [ ] Return Result types
   - [ ] Emit domain events

3. **Implement Infrastructure**
   - [ ] Implement repository interface
   - [ ] Handle actual I/O here
   - [ ] Adapt domain objects to storage format

4. **Add Interface Layer**
   - [ ] Translate user input to Command/Query
   - [ ] Execute via CommandBus/QueryBus
   - [ ] Translate Result to user output
   - [ ] NO business logic

### Before EVERY Commit

Run these commands from the repo root. Each must exit 0:

```bash
npm run typecheck
npm run check
npm test
```

Each Vitest run removes the `.townhall/` folder in the repo root (see Development Commands). `npm run check` does not fail on Biome infos, but CI does. Fix each info before a push.

Then check:

- [ ] No imports from infrastructure in core?
- [ ] All methods return Result types?
- [ ] All dependencies injected?
- [ ] Domain entities immutable?
- [ ] Business logic in core or simulations only?
- [ ] Tests for business logic?

## Development Commands

Use Node `^24.22.3 || >=26.13.1` (`.nvmrc`: 26.14.0) and npm 11. `.npmrc` sets `engine-strict=true`, so `npm ci` stops on other Node versions.

```bash
npm ci                # Install the exact versions in package-lock.json
npm run build         # Build dist/ with tsdown
npm run typecheck     # Type check src/ with TypeScript 7
npm run check         # Biome format, lint and import order on src/ and tests/; a warning fails
npm run format        # Biome format write
npm test              # Build dist/ (the e2e tests run dist/index.js), then one Vitest run
npm run test:watch    # Vitest in watch mode (run the build first)
```

Each Vitest run (`npm test`, `npm run test:watch`, `npm run test:coverage`) removes the `.townhall/` and `.townhall-test/` folders in the repo root. Move local data out first.

### CI and Lint Rules

- Workflow `CI` runs on each pull request to main and on each push to main, on Node 24 and 26. Keep the gate job name `ci`. CI must pass before a merge.
- CI fails on any Biome error, warning or info.
- Fix each Biome finding in the code. Do not turn a rule off, do not add `biome-ignore`, and do not rename to `_` to hide a finding.
- Do not add `any`. Do not add `as` or `as unknown as` to silence a rule.
- Do not add a brand cast. Create new branded IDs with the factory in `src/shared/contentId.ts`, which holds the only brand cast for new IDs. The older casts in the debate code are tracked in #51. Do not copy them.

## Common Violations and Fixes

### Violation 1: Business Logic in Wrong Layer

```typescript
// ❌ WRONG: Validation in CLI
if (content.length < 10) {
  console.error("Argument too short")
}

// ✅ FIX: Move to domain
class ArgumentValidator {
  validate(content: string): Result<void, ValidationError> {
    if (content.length < 10) {
      return err(new ValidationError("Argument too short"))
    }
    return ok(undefined)
  }
}
```

### Violation 2: Direct Infrastructure Access

```typescript
// ❌ WRONG: Handler using filesystem
class CreateArgumentHandler {
  execute(cmd: Command) {
    fs.writeFileSync('.townhall/...', data) // NO!
  }
}

// ✅ FIX: Use repository interface
class CreateArgumentHandler {
  constructor(private repo: IArgumentRepository) {}

  execute(cmd: Command) {
    return this.repo.save(argument)
  }
}
```

### Violation 3: Throwing Exceptions

```typescript
// ❌ WRONG: Throwing in business logic
findById(id: string): Argument {
  const arg = this.storage.get(id)
  if (!arg) throw new Error("Not found") // NO!
  return arg
}

// ✅ FIX: Return Result
findById(id: string): Result<Argument, NotFoundError> {
  const arg = this.storage.get(id)
  if (!arg) return err(new NotFoundError(id))
  return ok(arg)
}
```

## Testing Requirements

### Test Pyramid

1. **Unit Tests (70%)**
   - Test pure domain logic
   - No mocking required if architecture is correct
   - Fast, deterministic

2. **Integration Tests (20%)**
   - Test repository implementations
   - Test command/query handlers
   - Mock external services only

3. **E2E Tests (10%)**
   - Test full user workflows
   - Use real implementations

### Test Location Rules

```
tests/
├── unit/
│   ├── core/           # Domain logic tests
│   ├── simulations/    # Simulation type tests (debate/, decision/)
│   ├── application/    # Handler tests with mocked repos
│   ├── infrastructure/ # Adapter tests
│   ├── interfaces/     # CLI command tests
│   └── shared/         # Shared helper tests
├── integration/        # Cross-layer tests (read counts, multi-simulation)
│   ├── infrastructure/ # Repository tests with real I/O
│   └── interfaces/     # CLI tests with real storage
├── architecture/       # Layer boundary tests
├── contract/           # Contract tests (commands, tokens, validators)
├── e2e/                # Full flow tests (run dist/index.js)
└── helpers/            # Shared test helpers
```

## Git Commit Standards

### Commit Message Format

```
<type>(<scope>): <subject>

<body>

<footer>
```

Types:
- `feat`: New feature
- `fix`: Bug fix
- `refactor`: Code change that neither fixes nor adds
- `test`: Adding tests
- `docs`: Documentation only
- `style`: Formatting (NOT CSS)
- `perf`: Performance improvement
- `chore`: Maintenance

Scopes:
- `core`: Domain logic
- `app`: Application layer
- `infra`: Infrastructure
- `cli`: CLI interface
- `api`: API interface
- `mcp`: MCP interface

### Examples

```
feat(core): add Rebuttal entity with validation

- Rebuttal extends Argument with additional constraints
- Must reference existing argument
- Validates logical consistency

refactor(app): extract common command validation

- Move shared validation to BaseCommandHandler
- Reduce duplication across handlers
- All handlers now extend base class

fix(infra): handle concurrent file writes

- Add file locking mechanism
- Prevent corruption during parallel operations
- Fixes #123
```

## Architecture Decision Records (ADRs)

For ANY architectural change:

1. Create ADR file: `docs/adr/ADR-NNN-title.md`
2. Include:
   - Context: Why considering change
   - Decision: What we're doing
   - Consequences: Trade-offs
   - Alternatives: What we considered

**Existing ADRs:**
- `docs/adr/ADR-001-simulation-type-registration.md` - Multi-simulation architecture
- `docs/adr/ADR-002-decision-simulation-type.md` - Decision type, registry instance, shared HEAD and typed storage

## Performance Guidelines

### Optimization Rules

1. **Measure First**: Profile before optimizing
2. **Cache Strategically**: Only after measuring
3. **Batch Operations**: Reduce I/O calls
4. **Lazy Loading**: Load on demand
5. **Connection Pooling**: Reuse connections

### Performance Anti-Patterns

```typescript
// ❌ WRONG: N+1 queries
for (const id of argumentIds) {
  const arg = await repo.findById(id) // N database calls
}

// ✅ CORRECT: Batch fetch
const args = await repo.findByIds(argumentIds) // 1 call
```

## Security Requirements

### NEVER Commit These

- API keys, tokens, passwords
- `.env` files with secrets
- Private keys or certificates
- Database connection strings
- User data or PII

### Input Validation

```typescript
// ALWAYS validate at boundaries
class CreateArgumentCommand {
  constructor(params: unknown) {
    const validated = ArgumentSchema.parse(params) // Zod validation
    Object.assign(this, validated)
  }
}
```

## Monitoring and Logging

### Structured Logging

```typescript
// ✅ CORRECT: Structured, contextual
logger.info('Argument created', {
  argumentId: arg.id.value,
  agentId: arg.agentId.value,
  simulationId: context.simulationId,
  duration: performance.now() - startTime
})

// ❌ WRONG: Unstructured strings
console.log(`Created argument ${id} for agent ${agentId}`)
```

## Code Review Checklist

Before requesting review:

- [ ] Follows hexagonal architecture
- [ ] Uses Result types (no throws)
- [ ] Dependencies injected
- [ ] Domain logic in core or simulations only
- [ ] Interfaces are thin translators
- [ ] Tests cover business logic
- [ ] No security vulnerabilities
- [ ] Performance considered
- [ ] Documentation updated

## Questions?

If architectural decision unclear:
1. Check `docs/adr/` for Architecture Decision Records
2. Check `docs/architecture.md` for hexagonal architecture overview
3. Check existing code patterns in the relevant layer
4. Ask before implementing if still unclear

**Remember: Bad architecture is technical debt. Get it right the first time.**
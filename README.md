# Townhall CLI

A Git-inspired CLI for structured agent debate simulations with content-addressed storage.

## Installation

### For Development

Clone and run commands without building:

```bash
# Clone the repository
git clone <repository-url>
cd chorus

# Install dependencies
npm install

# Run commands during development
npm run dev -- init
npm run dev -- debate "Should AI be regulated?"
npm run dev -- --help
```

### For Production Use

Install globally to use `townhall` command anywhere:

```bash
# Clone the repository
git clone <repository-url>
cd chorus

# Install dependencies and build
npm install
npm run build

# Link globally (requires build first)
npm link

# Verify installation
townhall --help

# Now you can use it from any directory
cd ~/my-project
townhall init
```

**Note**: `npm link` creates a global symlink to the built CLI. You must run `npm run build` first, and rebuild after any code changes.

## Quick Start

```bash
# Initialize a new Townhall repository
townhall init

# Start a debate simulation
townhall debate "Should AI be regulated?"

# Submit arguments
townhall argument --agent <uuid> --type deductive \
  --premise "AI has societal impact" \
  --premise "Societal impact requires oversight" \
  --conclusion "AI should be regulated"

# View debate history
townhall log

# Submit rebuttals
townhall rebuttal --target <arg-id> --agent <uuid> \
  --type logical --argument-type deductive \
  --premise "Regulation can stifle innovation" \
  --conclusion "Minimal regulation is preferable"

# Concede points
townhall concede --target <arg-id> --agent <uuid> \
  --reason "convinced"

# Vote to close debate
townhall vote --agent <uuid> --yes
```

## Features

- **Git-like Storage**: Content-addressed immutable storage with SHA-256 hashing
- **Structured Arguments**: Support for deductive, inductive, and empirical argument types
- **Agent Management**: YAML frontmatter in Markdown files for agent definitions
- **Debate Tracking**: Single active debate with full history
- **Relationship Mapping**: Track rebuttals, concessions, and support chains
- **Short Hash Support**: Use Git-like short hashes for convenient references

## Architecture

Built with hexagonal architecture and CQRS pattern:

```
src/
├── core/           # Pure domain logic
├── application/    # Use cases and handlers
├── infrastructure/ # External implementations
└── interfaces/     # CLI adapter
```

## Agent Definition

Create agent files in `.townhall/agents/` with YAML frontmatter:

```markdown
---
id: f05482e4-324d-4b50-8be3-a49f870cd968
name: Alice
type: llm
capabilities: [debate, reasoning, analysis]
model: gpt-4
---

# Alice - Logical Reasoning Agent

Alice specializes in logical reasoning and structured argumentation...
```

## Commands Reference

### `townhall init`
Initialize a new Townhall repository in the current directory.

### `townhall debate <topic>`
Start a new debate simulation with the specified topic.

### `townhall decision <topic> [--min-proposals <n>]`
Start a decision and make it active. See the [decision commands](docs/cli-usage.md#townhall-decision) for proposals, ballots, and results.

### `townhall argument`
Submit a structured argument to the active debate.

Options:
- `--agent <uuid>`: Agent UUID
- `--type <type>`: Argument type (deductive, inductive, empirical)
- `--premise <premise...>`: Premises (for deductive)
- `--conclusion <text>`: Conclusion (for deductive)
- `--observation <obs...>`: Observations (for inductive)
- `--generalization <text>`: Generalization (for inductive)
- `--evidence <evidence...>`: Evidence (for empirical)
- `--claim <text>`: Claim (for empirical)
- `--relevance <text>`: Relevance explanation (for empirical)

### `townhall rebuttal`
Submit a rebuttal to an existing argument.

Options:
- `--target <id>`: Target argument ID (full or short hash)
- `--agent <uuid>`: Agent UUID
- `--type <type>`: Rebuttal type (logical, empirical, methodological)
- `--argument-type <type>`: Argument structure type
- Additional argument options based on argument type

### `townhall concede`
Concede a point to another argument.

Options:
- `--target <id>`: Target argument ID
- `--agent <uuid>`: Agent UUID
- `--reason <text>`: Reason (convinced, evidence, logic-superior)
- `--acknowledgement <text>`: Optional acknowledgement

### `townhall log`
View the history of the active debate or decision. A decision log shows proposals, evaluations, and objections in time order.

Options for debates only:
- `--graph`: Show argument relationships as tree
- `--agent <uuid>`: Filter by specific agent
- `--type <type>`: Filter by argument type
- `--limit <number>`: Limit number of entries
- `--json`: Output as JSON

### `townhall show`
Display detailed information about a specific argument.

Options:
- `<id>`: Argument ID (full or short hash)

### `townhall trace`
Show the complete argument chain (ancestors and descendants) for a specific argument.

Options:
- `<id>`: Argument ID (full or short hash)

### `townhall vote`
Vote to close the current debate.

Options:
- `--agent <uuid>`: Agent UUID (required)
- `--yes`: Vote to close the debate
- `--no`: Vote against closing the debate
- `--reason <text>`: Optional reason for your vote

Note: You must specify either `--yes` or `--no`

## Repository Structure

After initialization, Townhall creates:

```
.townhall/
├── objects/       # Content-addressed storage
├── refs/          # Active debate reference
├── index/         # Query optimization
└── agents/        # Agent definition files (MD)
```

## Development

Use Node.js `^24.22.3 || >=26.13.1` and npm 11. The `.nvmrc` file specifies Node.js `26.14.0`.

```bash
# Install dependencies
npm ci

# Run tests once (builds the CLI first)
npm test

# Build the CLI before you start watch mode
npm run build

# Run tests in watch mode
npm run test:watch

# Check types
npm run typecheck

# Check for lint errors
npm run lint

# Check code format
npm run format:check

# Run the CI Biome check (format, lint and import order; warnings fail)
npm run check
```

## Architecture Principles

- **Hexagonal Architecture**: Strict layer separation
- **CQRS Pattern**: Command/Query separation
- **Result Types**: No exceptions in business logic
- **Dependency Injection**: TSyringe for IoC
- **Immutable Entities**: Factory methods and freezing
- **Content-Addressed**: Git-like SHA-256 storage

## License

MIT

## Contributing

Contributions are welcome! Please ensure:
- All tests pass
- TypeScript compiles without errors
- Code follows existing patterns
- Documentation is updated
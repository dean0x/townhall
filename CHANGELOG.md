# Changelog

All notable changes to this project are in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.2.0] - 2026-12-12

### Breaking changes

- `townhall debate <topic>` replaces `townhall simulate debate <topic>`. The `simulate` command is removed.
- Node 24.22.3 or later on line 24, or Node 26.13.1 or later, is necessary. Node 22 and earlier are not supported (`engines.node` is `^24.22.3 || >=26.13.1`).
- All simulation types use one active simulation. A debate command on an active decision stops with a type mismatch error and asks for `checkout`. The other simulation does not change.
- `status` and `log` exit with code 1 when the active simulation reference or record can not be read. Before, they printed the "no active" text and exited with code 0.

### Added

- Decision simulation type. Agents add proposals, evaluations and objections, approve one or more proposals in one ballot, and close the decision with `decide`.
- Commands: `decision`, `propose`, `evaluate`, `object`, `resolve`, `approve` and `decide`.
- `status`, `log`, `list` and `checkout` show debates and decisions.
- Each stored simulation records its type. A debate file from an earlier release has no type and loads as a debate.
- Citation management with content-addressed storage.

### Changed

- The CLI checks structured input and stored records with Zod schemas.
- Storage writes go to a temporary file first. Decision records are write-once.
- Debate code moved to `src/simulations/debate/`. Core holds the shared contracts, the vote calculator and the relationship graph.
- The toolchain uses TypeScript 7, tsdown, Vitest and Biome. CI runs on Node 24 and Node 26.

### Fixed

- `townhall --version` prints the package version. Before, it printed `1.0.0`.
- Debate reads load records in batches, not one read for each record.
- Long input no longer slows down the input checks.

## [0.1.0] - 2025-10-25

- First development preview: debate simulation, arguments, rebuttals, concessions, close votes and agent records.

[0.2.0]: https://github.com/dean0x/townhall/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/dean0x/townhall/releases/tag/v0.1.0

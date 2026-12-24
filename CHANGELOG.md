# Changelog

All notable changes to this project are in this file.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project uses [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.3.2] - 2026-12-25

### Fixed

- Rebuttals and concessions keep their target. `log --graph` shows each reply below its target, `trace` includes all replies, and `show` lists rebuttals and concessions.
- `log` shows the same ID for a rebuttal as the `rebuttal` command. `show`, `trace` and `--target` accept this ID.
- `trace --depth` limits the depth. Before, the command always used a depth of 5. A value that is not a whole number from 1 to 100 stops the command with an error.
- `log --json` prints valid JSON.
- `citation --list` and `citation --stats` count each use of a citation. Before, a use with a short ID did not count. Arguments from 0.3.1 and earlier that used a short ID still do not count.
- `concede` stops with an error if the target is in another debate, as `rebuttal` does.
- The README and the CLI guide show commands and options that work.

### Changed

- Debug and info log lines come only with the new `--debug` option. All log lines go to stderr, so stdout has only the result.

### Replies from earlier releases

Townhall 0.3.1 and earlier did not store the target of a reply. These replies still load, and a new reply to them works. `log --graph` shows them at the top level, because their target is not known.

## [0.3.1] - 2026-12-20

### Fixed

- Debate vote rules: when a debate allows abstention, unanimous consensus does not need a ballot from each participant. A participant with no ballot counts as an abstention. The default debate rules do not change.
- The "votes needed" count under majority rules includes both the majority and the participation minimum. It reports when consensus is not possible.
- A debate does not load when its stored close votes hold two votes from one participant or a vote from a non-participant. The `vote` command never writes such votes, so debates that the CLI stored are not affected.

## [0.3.0] - 2026-12-17

### Breaking changes

- `townhall debate` does not accept the `--max-rounds` option. The debate did not use this value. The command now stops with an unknown option error and exit code 1 when you give it. The output does not show `Max Rounds`.

### Added

- Contributor files: `CONTRIBUTING.md`, `SECURITY.md`, issue templates and a pull request template.

## [0.2.0] - 2026-12-12

### Breaking changes

- `townhall debate <topic>` replaces `townhall simulate debate <topic>`. The `simulate` command is removed.
- Node 24.22.3 or later on line 24, or Node 26.13.1 or later, is necessary. Node 22 and earlier are not supported (`engines.node` is `^24.22.3 || >=26.13.1`; before, it was `>=20.0.0`).
- All simulation types use one active simulation. `townhall debate <topic>` and `townhall decision <topic>` create a simulation and make it active. A debate action, such as `argument` or `vote`, on an active decision stops with a type mismatch error and asks for `checkout`. A decision action on an active debate stops in the same way. The other simulation does not change.
- `status` and `log` exit with code 1 when the active simulation reference or record can not be read. Before, `status` printed `No simulation checked out.` and exited with code 0.
- `list` exits with code 1 and prints one error line for each simulation file that it can not read. Before, it skipped that file and exited with code 0.
- A stored debate whose topic has a control character, such as a newline or a tab, does not load. Commands that read it stop with an error, and `list` exits with code 1. Earlier releases accepted such a topic.

### Added

- Decision simulation type. Agents add proposals, evaluations and objections, approve one or more proposals in one ballot, and close the decision with `decide`.
- Commands: `decision`, `propose`, `evaluate`, `object`, `resolve`, `approve` and `decide`.
- `status`, `log`, `list` and `checkout` show debates and decisions. `list` and `checkout` show the simulation type.
- Each stored simulation records its type. A debate file from an earlier release has no type and loads as a debate, except for the topic rule in Breaking changes.
- Citations: the `citation` command and the `argument --cites` option. Citations use content-addressed storage.

### Changed

- The CLI checks structured input and stored records with Zod schemas.
- Control characters and invisible format characters in stored text print as visible codes.
- Storage writes go to a temporary file first. Decision records are write-once.
- Debate code moved to `src/simulations/debate/`. Core holds the shared contracts, the vote calculator and the relationship graph.
- The toolchain uses TypeScript 7, tsdown, Vitest and Biome. CI runs on Node 24 and Node 26.

### Fixed

- `townhall --version` prints the package version. Before, it printed `1.0.0`.
- `trace` reads the child arguments of a node in one call. It reads each ID once and limits the number of parallel file reads.
- Long input no longer slows down the input checks.

## [0.1.0] - 2025-10-25

- First development preview: debate simulation, arguments, rebuttals, concessions, close votes and agent records.

[Unreleased]: https://github.com/dean0x/townhall/compare/v0.3.2...HEAD
[0.3.2]: https://github.com/dean0x/townhall/compare/v0.3.1...v0.3.2
[0.3.1]: https://github.com/dean0x/townhall/compare/v0.3.0...v0.3.1
[0.3.0]: https://github.com/dean0x/townhall/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/dean0x/townhall/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/dean0x/townhall/releases/tag/v0.1.0

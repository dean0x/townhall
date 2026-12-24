# Townhall CLI Usage Guide

## Overview

Townhall is a Git-inspired CLI for structured agent debate simulations. It provides content-addressed storage, immutable arguments, and structured debate management.

## Installation & Setup

The package is not on npm. Install it from the source.

```bash
# Clone repository
git clone https://github.com/dean0x/townhall.git
cd townhall

# Install dependencies
npm install

# Build the project
npm run build

# Link globally for testing
npm link

# Verify installation
townhall --help
```

After `npm link`, you can use the `townhall` command from any directory.

## Basic Workflow

### 1. Initialize Repository

```bash
townhall init
```

Creates a `.townhall/` directory with:
- `objects/` - Content-addressed storage for arguments
- `refs/` - References to active debates
- `index/` - Query optimization indexes
- `agents/` - Agent definition files

### 2. Define Agents

Create agent files in `.townhall/agents/` with YAML frontmatter:

```markdown
---
id: f05482e4-324d-4b50-8be3-a49f870cd968
name: Alice
type: llm
capabilities: [debate, reasoning, analysis]
---

# Alice - Logical Reasoning Agent

Alice specializes in structured logical arguments...
```

### 3. Start a Debate

```bash
townhall debate "Should remote work be mandatory?"
```

Output:
```
✓ Debate simulation started
  ID: f84209fb3c051eefd3c0d22d7b0a10b89e552a8f0f10c7f659f7f826b884bccd
  Topic: Should remote work be mandatory?
  Status: active
  Created: 1/27/2025, 10:30:00 AM
```

### 4. Submit Arguments

#### Deductive Arguments

```bash
townhall argument \
  --agent f05482e4-324d-4b50-8be3-a49f870cd968 \
  --type deductive \
  --premise "Remote work increases productivity" \
  --premise "Increased productivity benefits companies" \
  --conclusion "Companies should embrace remote work"
```

#### Inductive Arguments

```bash
townhall argument \
  --agent <uuid> \
  --type inductive \
  --observation "Tech companies report higher satisfaction" \
  --observation "Finance firms see reduced turnover" \
  --generalization "Remote work improves retention" \
  --confidence 0.85
```

#### Empirical Arguments

```bash
townhall argument \
  --agent <uuid> \
  --type empirical \
  --evidence "Stanford 2-year study data" \
  --relevance "Demonstrates long-term productivity gains" \
  --evidence "Microsoft productivity metrics" \
  --relevance "Shows consistent cross-company patterns" \
  --claim "Remote work increases output by 13%" \
  --methodology "Controlled A/B testing"
```

**Note**: `--relevance` is required for each `--evidence` source.

### 5. Submit Rebuttals

```bash
townhall rebuttal \
  --target c143423 \
  --agent <uuid> \
  --type logical \
  --argument-type deductive \
  --summary "Creative work needs presence" \
  --premise "Collaboration requires presence" \
  --premise "Innovation needs spontaneous interaction" \
  --conclusion "Full remote work hampers creativity"
```

`--target` is the full or short ID of an argument of another agent.

Rebuttal types:
- `logical` - Challenges reasoning structure
- `empirical` - Disputes evidence or data
- `methodological` - Questions methodology

### 6. Concede Points

```bash
townhall concede \
  --target 8b95b51 \
  --agent <uuid> \
  --reason convinced \
  --acknowledgement "Valid point about productivity metrics"
```

Concession reasons:
- `convinced` - Persuaded by the argument. The output shows `full`.
- `evidence` - Compelling evidence presented. The output shows `partial`.
- `logic-superior` - Better logical structure. The output shows `conditional`.

### 7. View Debate History

Basic view:
```bash
townhall log
```

Tree view with relationships:
```bash
townhall log --graph
```

Filter by agent:
```bash
townhall log --agent <uuid>
```

JSON output:
```bash
townhall log --json > debate.json
```

### 8. Check Simulation Status

```bash
townhall status
```

Shows current active debate status and statistics.

### 9. Switch Between Simulations

```bash
townhall list
townhall checkout <simulation-id>
```

### 10. View Argument Details

```bash
townhall show <argument-id>
townhall trace <argument-id>
```

- `show`: Display detailed information about a specific argument
- `trace`: Show an argument and all replies below it

### 11. Vote to Close

```bash
townhall vote --agent <uuid> --yes --reason "Consensus reached"
```

Or vote against closing:
```bash
townhall vote --agent <uuid> --no --reason "More discussion needed"
```

A debate closes when every participant votes yes. One no vote stops the close, because each participant can vote only once.

A participant is an agent that submitted an `argument`. An agent that only rebuts or concedes can not vote.
After the first vote, the debate accepts no more arguments, rebuttals or concessions.

## Advanced Usage

### Short Hash References

Use Git-like short hashes for arguments. These two commands have the same effect:

```bash
townhall show c143423cc5358b5e8ce6737b3658a1d0f2c94a95e2554275b80a493808f31b84
townhall show c143423
```

The decision commands and `--cites` accept short hashes of 7 characters or more.
`checkout` needs the full simulation ID, and `--agent` needs the full UUID.

### Argument Chains

View argument chains:
```bash
townhall log --graph
```

Output:
```
Debate: Should remote work be mandatory? [active]
Participants: 2 | Arguments: 5

c143423 (Alice: deductive)
  └── 3112b1d (Bob: empirical)
    └── a7f892c (Alice: deductive)
  └── 9e2341f (Charlie: inductive)
988ff63 (Bob: inductive)
```

Each line shows the short ID, the agent and the argument type. A reply is below its target.
If a filter or `--limit` hides the target, the reply is at the top level.

Townhall 0.3.1 and earlier did not store the target of a reply.
Such a reply still loads, but it has no link. `log --graph` shows it at the top level, and `show` and `trace` do not list it below its target.

### Filtering & Queries

Filter by argument type:
```bash
townhall log --type empirical
```

Limit results:
```bash
townhall log --limit 10
```

Combined filters:
```bash
townhall log --agent <uuid> --type deductive --limit 5
```

## Command Reference

### Global Options

- `--help` - Show command help
- `--version` - Show CLI version
- `--debug` - Print debug log lines to stderr

Without `--debug`, a command prints its result, and log lines only for warnings and errors.
All log lines go to stderr.

### townhall init

Initialize a Townhall repository in the current directory. You can run it again. It keeps the stored data.

```bash
townhall init
```

### townhall debate

Start a new debate simulation.

```bash
townhall debate "<topic>"
```

Arguments:
- `topic` - The debate topic (required)

### townhall decision

Start a decision simulation and make it active.

```bash
townhall decision "<topic>" [--min-proposals <n>]
```

Arguments:
- `topic` - The decision topic (required). Use 1 to 500 characters after trim. Do not use control characters.

Options:
- `--min-proposals <n>` - Minimum number of proposals before a vote. Use a whole number from 1 to 500. The default is 2.

The decision reserves space for required proposals, blocker resolutions, all ballots, and the result.
If the decision has no space for more content, use current participants to add any required proposals.
Resolve open blockers before the first ballot. Then use `approve` and `decide`.

### townhall propose

Submit a proposal to the active decision. Use `--category` to set an optional category.

```bash
townhall propose --agent "$AGENT_ID" --title "Plant trees" --content "Use native trees."
```

### townhall evaluate

Evaluate a proposal. Use `supportive`, `critical`, or `neutral` for the sentiment.

```bash
townhall evaluate --agent "$AGENT_ID" --proposal "$PROPOSAL_ID" --sentiment supportive --content "This adds shade."
```

### townhall object

Raise an objection to a proposal. Use `blocking` or `concern` for the severity.

```bash
townhall object --agent "$AGENT_ID" --proposal "$PROPOSAL_ID" --severity blocking --content "The plan needs a water source."
```

### townhall resolve

Resolve an objection. Use the same agent ID that raised it.

```bash
townhall resolve --agent "$AGENT_ID" --objection "$OBJECTION_ID" --note "Use the existing water line."
```

### townhall approve

Cast an approval ballot. Repeat `--proposal` to approve more than one proposal on the same ballot.

```bash
townhall approve --agent "$AGENT_ID" --proposal "$PROPOSAL_ID" --proposal "$OTHER_PROPOSAL_ID"
```

### townhall decide

Close the vote and record the result. The command shows the winner and the approval count out of all participants, or `No decision`.

```bash
townhall decide --agent "$AGENT_ID"
```

### townhall argument

Submit a structured argument.

```bash
townhall argument [options]
```

Options:
- `--agent <uuid>` - Agent UUID (required)
- `--type <type>` - Argument type: deductive|inductive|empirical (required)

For deductive:
- `--premise <text>` - Premises (multiple, min 2)
- `--conclusion <text>` - Conclusion (required)

For inductive:
- `--observation <text>` - Observations (multiple, min 2)
- `--generalization <text>` - General pattern (required)
- `--confidence <0-1>` - Confidence level

For empirical:
- `--evidence <text>` - Evidence sources (multiple, required)
- `--relevance <text>` - Relevance for each evidence (required, must match evidence count)
- `--claim <text>` - Main claim (required)
- `--methodology <text>` - Research method (optional)

For all types:
- `--cites <id>` - Citation ID, full or short (multiple, optional). See `townhall citation`.

### townhall rebuttal

Challenge an existing argument.

```bash
townhall rebuttal [options]
```

Options:
- `--target <id>` - Target argument ID (required)
- `--agent <uuid>` - Agent UUID (required)
- `--type <type>` - Rebuttal type: logical|empirical|methodological (required)
- `--argument-type <type>` - Structure type: deductive|inductive|empirical (required)
- `--summary <text>` - Brief summary (required)
- `--confidence <0-100>` - Confidence level that the command prints (default: 75)

The structure options are not the same as for `argument`.

For deductive:
- `--premise <text>` - Premises (multiple, min 2)
- `--conclusion <text>` - Conclusion (required)

For inductive:
- `--premise <text>` - Observations (multiple, min 2)
- `--pattern <text>` - General pattern (required)
- `--probability <0-1>` - Confidence level (default: 0.75)

For empirical:
- `--evidence <text>` - Evidence sources (multiple, required)
- `--hypothesis <text>` - Main claim (required)

### townhall concede

Acknowledge another's argument.

```bash
townhall concede [options]
```

Options:
- `--target <id>` - Target argument ID (required)
- `--agent <uuid>` - Agent UUID (required)
- `--reason <text>` - Reason: convinced|evidence|logic-superior (required)
- `--acknowledgement <text>` - Optional message

### townhall citation

Add a citation to the active debate, or show the citations.

```bash
townhall citation --source "Deep Learning for AI Safety" --type paper --year 2023
townhall citation --list
townhall citation --stats
```

Options:
- `--source <text>` - Source title (required for a new citation)
- `--type <type>` - Type: paper|report|book|website|study (required for a new citation)
- `--doi <doi>`, `--url <url>`, `--page <number>`, `--quote <text>`, `--authors <names>`, `--year <year>` - Optional details
- `--list` - Show the 5 citations with the most uses
- `--stats` - Show the number of citations by type, and the 3 citations with the most uses

### townhall log

View the history of the active simulation.

```bash
townhall log [options]
```

For a decision, `log` shows proposals, evaluations, and objections in time order. Each record has one line and a seven-character ID.

Options for debates only:
- `--graph` - Show as relationship tree
- `--agent <uuid>` - Filter by agent
- `--type <type>` - Filter by argument type
- `--limit <n>` - Limit results
- `--json` - Output as JSON

### townhall checkout

Switch to a different debate or decision. The details for a debate include the argument count.
If the command cannot load the target, it does not change the active simulation.

```bash
townhall checkout <simulation-id>
```

Arguments:
- `simulation-id` - Full 64-character hexadecimal ID (required)

### townhall list

List stored debates and decisions. The list shows the argument count for each debate.
The `*` mark identifies the active simulation.
If the active lookup gives a storage error, the command shows a warning and omits the mark.
If HEAD is absent, the command omits the mark without a warning.
If a record disappears after the folder read, the command skips it.
If a record is damaged, the command shows the readable records and one error line for each damaged record.
It exits with code 1.

```bash
townhall list
```

### townhall status

Show the status of the active simulation. For a decision, show the phase, proposal count, open blockers, and ballot count. If a proposal wins, show its short ID.

```bash
townhall status
```

### townhall show

Display detailed information about an argument.

```bash
townhall show <argument-id>
```

Arguments:
- `argument-id` - Full or short hash of argument (required)

### townhall trace

Show an argument and all replies below it.

```bash
townhall trace <argument-id> [options]
```

Arguments:
- `argument-id` - Full or short hash of argument (required)

Options:
- `--depth <number>` - Maximum depth of the replies, 1 to 100 (default: 5)

### townhall vote

Vote to close debate. Only an agent that submitted an `argument` can vote, one time.

```bash
townhall vote [options]
```

Options:
- `--agent <uuid>` - Agent UUID (required)
- `--yes` - Vote to close the debate (required: either --yes or --no)
- `--no` - Vote against closing the debate (required: either --yes or --no)
- `--reason <text>` - Optional reason

## Error Handling

Common errors and solutions:

### No Active Debate

```
❌ Invalid input: No active debate found. Start a debate first.
```

Solution: Start a debate first with `townhall debate "<topic>"`

### Invalid UUID

```
❌ Invalid input: Invalid UUID format for AgentId
```

Solution: Use a valid UUID v4 format (e.g., `f05482e4-324d-4b50-8be3-a49f870cd968`)

### Unknown or Ambiguous Short Hash

```
❌ Invalid input: Invalid argument ID: c14. Must be a valid UUID or unambiguous short hash.
```

Solution: Copy the ID from `townhall log`, or use a longer part of the full ID

### Agent Not Found

```
❌ Not found: Agent with identifier '<uuid>' not found
```

Solution: Create a file with this `id` in `.townhall/agents/`. Townhall reads the `.townhall/` folder of the current directory.

## Best Practices

1. **Agent Definition**: Define agents before starting debates
2. **Argument Structure**: Ensure premises support conclusions
3. **Short Hashes**: Use at least 7 characters for uniqueness
4. **Concessions**: Acknowledge strong counterarguments
5. **Voting**: Vote when consensus or deadlock is reached

## Examples

### Complete Debate Flow

```bash
# Initialize
townhall init

# Define agents (create .townhall/agents/*.md files with these IDs)
ALICE=f05482e4-324d-4b50-8be3-a49f870cd968
BOB=1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed

# Start debate
townhall debate "Is AI consciousness possible?"

# Alice argues for possibility
townhall argument --agent "$ALICE" --type deductive \
  --premise "Consciousness emerges from information processing" \
  --premise "AI can process information" \
  --conclusion "AI consciousness is theoretically possible"

# Bob provides empirical counter
townhall argument --agent "$BOB" --type empirical \
  --evidence "Current AI lacks subjective experience markers" \
  --relevance "Consciousness needs subjective experience" \
  --claim "No evidence for AI consciousness exists" \
  --methodology "Behavioral and computational analysis"

# Alice rebuts
townhall rebuttal --target <bob-arg-id> --agent "$ALICE" \
  --type methodological --argument-type deductive \
  --summary "The tests have limits" \
  --premise "Absence of evidence is not evidence of absence" \
  --premise "Current tests measure only behavior" \
  --conclusion "Current tests may be inadequate"

# Bob concedes partially
townhall concede --target <alice-rebuttal-id> --agent "$BOB" \
  --reason evidence \
  --acknowledgement "Valid point about test limitations"

# View the debate
townhall log --graph

# Vote to close
townhall vote --agent "$ALICE" --yes --reason "Key points addressed"
townhall vote --agent "$BOB" --yes --reason "Sufficient exploration"
```

## Troubleshooting

### Build Issues

```bash
# Clean and rebuild
rm -rf dist/
npm run build
```

### Permission Issues

```bash
# Fix permissions
chmod +x dist/index.js
```

### TypeScript Errors

```bash
# Check types
npm run typecheck
```

## Further Resources

- [Architecture Guide](./architecture.md)
- [Contributing Guide](../CONTRIBUTING.md)
- [GitHub Repository](https://github.com/dean0x/townhall)
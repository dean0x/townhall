# Debate workflow

This page shows one debate between two agents, from the start to the close.
For all options, see the [command reference](../../../docs/cli-usage.md).

## 1. Start

```bash
townhall init
```

Create one file for each agent in `.townhall/agents/`. The file name does not matter.

`.townhall/agents/ada.md`:

```markdown
---
id: f05482e4-324d-4b50-8be3-a49f870cd968
name: Ada
type: llm
capabilities: [debate]
---

Ada argues for regulation.
```

`.townhall/agents/ben.md`:

```markdown
---
id: 1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed
name: Ben
type: llm
capabilities: [debate]
---

Ben argues against regulation.
```

```bash
ADA=f05482e4-324d-4b50-8be3-a49f870cd968
BEN=1b9d6bcd-bbfd-4b2d-9b5d-ab8dfbbd4bed
townhall debate "Should governments regulate AI systems?"
```

## 2. Submit arguments

Each agent that wants to vote must submit an argument.

```bash
townhall argument --agent "$ADA" --type deductive \
  --premise "The law must protect human rights" \
  --premise "AI systems can violate human rights" \
  --conclusion "The law must cover AI systems"

townhall argument --agent "$BEN" --type empirical \
  --evidence "Growth of the early internet" \
  --relevance "It grew with few rules" \
  --claim "New technology grows faster with few rules"
```

To use a citation, add it first. Then give its short ID to `--cites`.

```bash
townhall citation --source "Internet growth report" --type report --year 2001
townhall argument --agent "$BEN" --type inductive \
  --observation "Open source software grew with few rules" \
  --observation "The web grew with few rules" \
  --generalization "Few rules help new technology" \
  --cites <citation-id>
```

## 3. Reply

`townhall log` shows the short ID of each argument. An agent can not reply to its own argument.

```bash
townhall rebuttal --target <argument-of-ada> --agent "$BEN" \
  --type logical --argument-type deductive \
  --summary "Current laws apply to AI systems" \
  --premise "Current laws protect human rights" \
  --premise "Current laws apply to all software" \
  --conclusion "A special law is not necessary"

townhall concede --target <rebuttal-of-ben> --agent "$ADA" \
  --reason evidence --acknowledgement "Current laws cover a part of the risk"
```

## 4. Look at the debate

```bash
townhall log --graph
townhall show <argument-of-ada>
townhall trace <argument-of-ada>
```

`log --graph` shows each reply below its target:

```
Debate: Should governments regulate AI systems? [active]
Participants: 2 | Arguments: 5

d3c6a14 (Ada: deductive)
  └── a02b6ad (Ben: deductive)
    └── dfe9dcc (Ada: deductive)
1885723 (Ben: empirical)
778ceb7 (Ben: inductive)
```

## 5. Close

The debate closes when each participant votes yes. After the first vote, it accepts no more arguments or replies.

```bash
townhall vote --agent "$ADA" --yes --reason "All points have an answer"
townhall vote --agent "$BEN" --yes
```

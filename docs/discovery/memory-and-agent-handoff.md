# Memory and agent handoff

Keeping what we know outside any one agent, so another can pick up the work. It follows from [Vendor CLI sub-agents](vendor-cli-subagents.md).

> **Note, 2026-12-09:** see [Memory approach](memory-approach.md). The owner now leans against a maintained memory layer, because every maintained artifact costs effort and tokens. Questionable below: "The host owns the memory" with preferences, decisions and a summary of each conversation kept up to date, and the open question about memory as files or a database. Still stands: records of events, the work itself as source of truth, and a handoff packet built from repo state and recent events. A raw conversation log with search, instead of curated memory, is the current leaning. Delegated runs to vendor CLIs must be recorded in that log too (see the new doc); the packet and the run's result are part of what is kept.

## The owner's ideas

- Usage is checked on demand, not continuously. When a task stops or is interrupted, the orchestrator checks whether the agent is still available (usage left, server up). If not, it moves the task to another agent with the context it needs.
- Memory and context live in a layer separate from the agents, loosely coupled or fully decoupled.
- The work does not depend on which agent does it. Any agent given the information and instructions should be able to carry it out.
- Some lost context and extra tokens at a handoff are acceptable. The alternative is waiting for the limit to reset.

As agreed earlier, you are told and asked before work moves to another agent.

## Suggested design

Not agreed.

- The host owns the memory: project instructions, preferences, decisions, the event log, current state and a summary of each conversation. Each run gets a handoff packet built from it.
- A failed agent cannot summarise itself. So the host records progress as it happens, from the agent's event stream: what was asked, what was done, which files changed and what is still open. It takes checkpoints at natural points.
- The work itself is the source of truth for what has been done: the files, git history, or the equivalent for work that is not code. A new agent looks at the actual state instead of trusting a transcript.
- A packet holds the goal and constraints, the relevant preferences and rules, decisions already made, what is done and what remains, the current state and recent relevant events. Keep it small.
- Each vendor reads instructions from its own file, such as `CLAUDE.md` or `AGENTS.md`, with its own equivalent for Antigravity. Keep one source and have the host render it for each. Skills and tools may not carry across.

## What is lost anyway

- Whatever the first agent read or worked out but never wrote down.
- Quality may differ between agents.
- A half-applied change may need checking before work continues.

## Still open

- What exactly goes in a packet, and how large is it?
- How are checkpoints made cheaply: rules over the event stream, or a summary written by a model?
- How is partial work checked before another agent continues?
- Is the memory kept as files, a database or both? The data folder is decided: see [Where the service keeps its data](storage-locations.md).
- How does it relate to Pi Durable's own stored state?
- Which instruction format is the single source?
- Do skills and tools work across vendors?

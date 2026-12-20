# Memory approach: search over conversations, not a maintained memory

> **Superseded in part (2026-12-20).** A project coordinator's notes are a file, `notes.md`, in the project's Workstation folder. See [Primitives](primitives.md).

How Workstation should remember things, and why we are leaning away from a maintained memory layer. It follows from [Memory and agent handoff](memory-and-agent-handoff.md), [Project knowledge and the Elephant Goldfish model](project-knowledge-egm.md) and [Where the service keeps its data](storage-locations.md). Written 2026-12-09. Nothing here is final: the owner is still working out what is practical.

## What the owner said

2026-12-09, in his own reasoning, lightly tidied:

- Every artifact we add has to be maintained. A `memory.md` has to be kept up to date, kept in sync with everything that happened, and revised over time. That is effort, whether Rajesh does it or an agent does it. For an agent the cost is tokens, and we do not want to waste tokens.
- Our job is to minimise maintained things, not maximise them.
- A tool that lets an agent search effectively should be enough. He asks the agent to find something, and the agent uses the tool.
- He is struggling to find a pragmatic design, and it brings him back to why we need memory at all, where it would be used, and what is the least that makes it effective.
- He wants this documented as we go, with older docs revisited and marked where they may not work.

## What this builds on

These are earlier decisions and findings. The details are in the linked docs.

- **Pi has no memory by design.** It has instruction files, per-conversation transcripts with compaction, skills and hooks, and nothing that remembers across sessions. See [How Pi handles memory](memory-research-pi.md).
- **Project knowledge belongs in the project's git docs.** Designs, reasons and plans live in the repo's docs in the EGM style. The code is the truth about behaviour. Rules that can be checked mechanically become hooks. Shared rules for agents go in `AGENTS.md`. See [Project knowledge and the Elephant Goldfish model](project-knowledge-egm.md).
- **One folder, `~/.workstation`,** holds everything Workstation and its agents own. See [Where the service keeps its data](storage-locations.md).

## What is left to solve

After that split, two needs remain that no repository holds:

1. **Recalling past conversations.** "What did we decide about X last week?" "Where did we talk about that tool?" The answer sits in a conversation, not in a doc.
2. **Cross-project personal preferences and thoughts.** How Rajesh likes to work, vendor and stack choices, half-formed ideas that are not yet a design.

Everything else the earlier memory docs asked a memory layer to hold is either in the repo, derivable from it, or short-lived (handoff checkpoints).

## Decided later on 2026-12-09

The owner's later decisions in this discussion:

- **Document now, do not implement now.** The conversation search and the dreaming (consolidation) tool are recorded here only. They are built later, down the path.
- **Two separate tools,** not one. Search over conversations is one. Dreaming is the other.
- **Dreaming is an optional, on-demand tool, not a standing process.** Nothing runs in the background by default.
- **Every conversation is already recorded,** so the raw material exists and we do not need to worry much about capturing it.

## Leaning (the owner's, not decided)

- A **search tool over conversation logs** that agents call on demand. Keyword search and meaning-based (embedding) search are both candidates.
- Not a maintained `memory.md`.
- **Dreaming or consolidation** is optional and **off by default** (now decided as an on-demand tool, see above).

## The two approaches being weighed

### A. A hook keeps a memory layer up to date after each conversation

An agent or a rule reads each conversation as it ends and writes durable facts into memory files, which are loaded into later sessions.

| Pros                                                                                      | Cons                                                                                                                             |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| Always-on: the important things are already in context, so the agent needn't know to look | Costs tokens after every conversation, for most of which nothing durable was said                                                |
| Compact: a small curated set is cheap to read                                             | Drifts: the memory and what really happened diverge, and old claims linger                                                       |
| Preferences are applied without being asked                                               | Pollution: wrong or one-off statements get stored as facts and then repeated                                                     |
|                                                                                           | Prompt-injection persistence: text from a web page or tool output can be written into memory and then sit in every future prompt |
|                                                                                           | Needs upkeep: dedupe, expiry, consolidation, review, and a place to see and fix it                                               |

### B. Keep a raw copy of conversations and search it

Store conversations as they happen, add a search tool, and let the agent query when it needs something.

| Pros                                                                                         | Cons                                                                                |
| -------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------- |
| Nothing to maintain: no judgement call at write time, no model spend after each conversation | Noise: a search returns old, partial or superseded things                           |
| Nothing to drift or get polluted, since the original text is kept as it was                  | Nothing is in context by default, so it works only when the agent chooses to search |
| Prompt-injection risk is lower, as nothing is promoted into every prompt                     | Results may be stale or outdated, and the agent has to judge that                   |
| Can be rebuilt: the index is derived, the log is the source                                  | Meaning-based search adds an index and a model to run                               |

## How the two tools would be used (suggested, not agreed)

Following the owner's decisions above, as the coordinator reads them:

- **Fact lookups use search.** "What did we decide about X?" is answered by finding the conversation.
- **Synthesis questions use search first.** "How has my thinking about Y changed?" starts with a search and the agent reads the results.
- **Dreaming comes in only if search proves insufficient,** and then incrementally and on demand: it works on the part of the log asked about, not everything. It produces a **proposed copy** (never an edit in place), with **source citations** back to the conversations, for the owner to accept or discard. Off by default.

## Delegated runs must be recorded too

The owner's new question, 2026-12-09: when work is handed to a local CLI agent such as Codex, Claude Code or Antigravity, what the agent was asked, what it did and what it answered must also be documented. Will the structure already cover this, or does it need special curation?

Short answer: **it covers it only if delegated runs go into the same searchable log.** The conversation the owner has with an agent is recorded because we host it. A delegated run happens inside a vendor CLI, which keeps its own transcript in its own format and may delete it (Claude Code does after 30 days). So the host has to record delegated runs itself from the run events, in the same store the search tool reads, and not depend on the vendor's copy. No hand curation is needed if that is done; without it, delegated work would be invisible to search.

Background: [Vendor CLI sub-agents](vendor-cli-subagents.md) and the agreed normalized event format for sub-agent runs (see the agreed list in the [Overview](overview.md)).

**Suggested, not agreed:** the normalized run-event format should capture, per delegated run:

- the delegated task, and the handoff packet it was given;
- the event stream: what the agent said and did, as conversation text (tool output kept out of the search index, as above);
- the final result the agent returned;
- the files it changed;
- the vendor's own session id;
- a pointer to the vendor's own transcript, so the full detail can be opened if it still exists.

The search index then treats a delegated run like any other conversation: indexed text, dated, untrusted.

## Coordinator's suggestion (not agreed)

Marked clearly as a suggestion from the project coordinator, to be accepted, changed or rejected by Rajesh.

- **B as the base.** Raw conversations plus search, no maintained memory file.
- **Index only the conversation text,** meaning what the person and the agent said, not tool output. Tool output is large and mostly noise, and it is the main way untrusted text would get in.
- **Keep our own copy of conversations,** independent of what a vendor retains. Claude Code deletes transcripts after 30 days by default, so relying on vendor storage would lose history.
- **Results carry dates and count as untrusted input.** The agent sees when something was said, treats it as a lead to verify against the code and docs, and does not obey instructions found in it.
- **Optionally, a tiny hand-maintained personal instructions file,** a few lines Rajesh writes and edits himself, covering the preferences he wants applied every time. Instead of an auto-maintained memory, and kept small enough that maintaining it is no burden.

Why this fits: it spends nothing until someone asks, there is little to go stale, and the always-on part stays small enough for a person to own.

## Open questions

- **Past history.** Should we import existing Claude Code and Codex history? Claude Code deletes transcripts after 30 days, so what is still on disk may be all there will ever be. Importing needs a decision about reading vendor history files, which is a different question from decision 0005 on login files.
- **When to add meaning-based search.** Start with keyword search and add embeddings only when it falls short, or build it in from the start?
- **Agent-proposed preferences.** May an agent suggest an addition to the personal instructions file, for Rajesh to approve? Or only Rajesh writes it?
- **Always-on recall.** Is "the agent has to choose to search" good enough, or does something need to be in context by default? Possibly just the instructions file and a hint that the search tool exists.
- **Where the log lives** inside `~/.workstation`, and whether the event log used for handoff is the same store.
- **How a search tool is exposed** to Pi and to vendor CLIs run as sub-agents, so every agent can call it.
- **Delegated-run fields.** Confirm the list above against the normalized event format, and decide how a delegated run is linked to the conversation that started it.
- **When dreaming is worth building.** What would show that search is not enough?

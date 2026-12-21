# How Pi handles memory

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

What Pi and Pi Durable offer for memory today, what is missing for Workstation, and ideas for the memory layer. It follows from [Memory and agent handoff](memory-and-agent-handoff.md) and [Where the service keeps its data](storage-locations.md).

Researched 2026-12-09 from a shallow clone of `earendil-works/pi` at commit `10724db` (2026-12-08; `packages/durable` 1.8.0, experimental). Everything below was read in that source or its docs unless marked **unverified**. Rajesh's "Doable" is read as Pi Durable.

> **Note, 2026-12-09:** the findings about what Pi has and lacks still hold. The "Ideas for Workstation" below assume we build and maintain a memory layer (capture, consolidation, expiry, a review queue, working-state documents, the `propose` and `packet` interface). The owner is now leaning against that, because maintenance costs effort and tokens: see [Memory approach](memory-approach.md). Most questionable: ideas 1, 3 and 6. Ideas 4 (project is an id, not a path), 7 (memory is untrusted input) and 8 (pin Pi behind our own interface) survive. The open question on embeddings is carried to the new doc.

## Short answer

Pi has **no memory feature in the sense Workstation needs**. There is no cross-session store, no "remember this" tool, no learned preferences, no retrieval or search over past work, and nothing that grows by itself. A search of `coding-agent`, `durable` and `agent` source for agent memory found nothing. What exists is four building blocks that a memory layer can sit on:

1. Instruction files read into the system prompt (`AGENTS.md` and friends).
2. A per-conversation transcript, kept forever, with compaction summaries over it.
3. Skills (instructions loaded on demand).
4. Extension hooks and typed documents that let a host add its own state and decide what goes into each request.

So the memory layer is ours to build. The good news is that Pi's hooks are enough to do it without forking.

## Layers Pi has

| Layer                   | Where it lives                                                                        | What goes into the prompt                                                      | Grows?                                     |
| ----------------------- | ------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ | ------------------------------------------ |
| Global instructions     | `<agent-dir>/AGENTS.md` (or `AGENTS.override.md`, `CLAUDE.md`), default `~/.pi/agent` | Whole file, every request                                                      | Only if a person edits it                  |
| Project instructions    | `AGENTS.md` / `CLAUDE.md` in the working folder and each parent                       | Whole files, nearest last, no size limit                                       | Same                                       |
| System prompt overrides | `SYSTEM.md`, `APPEND_SYSTEM.md`, global and in `.pi/`                                 | Replace or extend the prompt                                                   | Same                                       |
| Skills                  | `~/.pi/agent/skills`, `.pi/skills`, `~/.agents/skills`, `.agents/skills`              | Only name, description and path; the model reads `SKILL.md` when it decides to | Same                                       |
| Session transcript      | JSONL under `~/.pi/agent/sessions/--<cwd>--/`, one file per session, tree of entries  | The active branch, after compaction                                            | Yes, append-only                           |
| Compaction summary      | An entry in the session                                                               | Replaces older messages                                                        | Rewritten at each compaction               |
| Branch summary          | An entry added when you leave a branch in `/tree`                                     | Attached to the branch you enter                                               | Per branch                                 |
| Extension state         | `pi.appendEntry()` entries in the session, or tool-result `details`                   | Not sent to the model unless an extension injects it                           | Per session                                |
| Durable documents       | Typed JSON next to the transcript, committed with entries                             | Only through prompt sections an extension writes                               | Per conversation (or per scope you define) |

Sources: `packages/coding-agent/docs/configuration.md`, `sessions.md`, `session-format.md`, `skills.md`, `compaction.md`; `packages/coding-agent/src/core/resource-loader.ts` (`loadProjectContextFiles`); `packages/durable/README.md`.

### Instruction files

- Discovery order: the agent directory first, then each directory from the root down to the working folder. In each directory the candidates are `AGENTS.override.md`, `AGENTS.md`, `AGENTS.MD`, `CLAUDE.md`, `CLAUDE.MD`, first match wins. (`resource-loader.ts` line 215.)
- Pi reads `CLAUDE.md` as well as `AGENTS.md`, so one file can serve both.
- Files load whether or not the project is trusted, which `security.md` calls a prompt-injection surface.
- `--no-context-files` turns discovery off.
- There is no size cap, no summarising and no relevance filtering. A large file costs its full size on every request.
- Whether the text is re-read on every request or only at start: in `coding-agent` a `/reload` is needed after editing; in the p4 prototype the section is read at each request (see below).

### Sessions and compaction

- A session is a JSONL file with a header and then entries linked by `id` / `parentId`, so one file holds a tree (branching in place). Version 3 of the format. (`session-format.md`.)
- Sessions are grouped by the working directory they started in. `--continue` resumes the latest one for the current folder. `--no-session` makes a run ephemeral.
- Compaction triggers when `contextTokens > contextWindow - reserveTokens` (default reserve 16,384), keeps about 20k recent tokens, and appends a `CompactionEntry` with the summary and `firstKeptEntryId`. Original entries stay on disk. Repeated compactions feed the previous summary in as context and update it.
- The summary prompt is a fixed structure: Goal, Constraints & Preferences, Progress (Done, In Progress, Blocked), Key Decisions, Next Steps, Critical Context. Read in `compaction.ts` lines 509 to 580. File reads and edits are tracked cumulatively across compactions.
- Extensions can replace the summary with `session_before_compact` (the `custom-compaction.ts` example uses a cheaper model for it).

### Pi Durable specifics

- Storage: memory, IndexedDB, SQLite (one file, WAL), JSONL directory, Cloudflare Durable Object. One writer process per storage, no cross-process locking.
- A conversation is a transcript of immutable entries. `reset()` starts a new context from nothing or from a handoff note; older entries remain stored. A tool can return `control: { handoff: "..." }` to do the same mid-run.
- Compaction is a durable task with its own policy per conversation and per model (`reserveTokens`, `keepRecentTokens`, `backgroundTokens`, `modelOverrides`). It starts in the background before the hard threshold, so the run is not blocked. A `beforeCompact` hook can decline or supply the summary. Raw history is never changed by it. (`spec.md` section 8.7.)
- Hooks read the raw history through `api.entry()` and `api.entries()`, which compaction never changes. That is how an extension can mine the full record.
- System prompt: each extension contributes named sections, rendered in order before each request, seeing the resolved agent, the environment and committed documents. A conversation's `instructions` render last. Changes are stored as patch entries, so an unchanged prefix keeps provider caching. (`README.md`, "System Prompt"; `spec.md` section 7.4.)
- `afterRun` hooks can start durable tasks when a run answers, with access to the run's entries even if a compaction summarised them. That is the natural slot for "write memory after each run".
- `defineDoc` gives typed, versioned JSON state with scope, history (`latest` or `rewindable`), fork behaviour and migrations. It is committed atomically with entries.
- Code mode has `store(key, value)` and `load(key)`: JSON values kept per conversation, a fork sees them as at its entry. Only that scope.
- `tool_search` and deferred tools let a large tool set stay out of the prompt until loaded. The same pattern fits memory: keep it out of the prompt and give the model a search tool.

### What the p4 prototype adds (`apps/p4`)

- `plugins/prompt`: an AGENTS.md section named `project_context`, read at each request so an edit reaches the next request. Sources, in order: the server's global file `~/.pi/p4/AGENTS.override.md` or `AGENTS.md`, the machine's global file when the hands are on another machine, then every folder from `/` down to the working folder. Each file is tagged with its path. Per-agent switches turn each source on or off. No size limit.
- `plugins/notes`: a notebook of notes per "thing", with add, edit, remove, order and author. It is a people-facing notes feature (a table with notebook, note id, text, time, author). I found no agent tool or prompt section that reads it, so it is **not agent memory**. **Unverified** whether Earendil plans to connect it.
- `plugins/sessions` (per-session agent, `setCompaction`) and `plugins/things` (workspaces, roles) are structure and access control, not memory.
- p4 keeps its own global folder, `~/.pi/p4`, which is a second precedent, next to `~/.pi/agent`, for a home dotfolder holding both config and instructions.

## What is missing for Workstation

Against the four kinds of memory in the brief:

| Need                                                        | Pi today                                                                                                           | Gap                                                                                                                            |
| ----------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------ |
| Preferences (how Rajesh wants things done)                  | Hand-edited global `AGENTS.md`                                                                                     | No capture from conversation, no structure, no per-vendor rendering, no dedupe or expiry                                       |
| Project knowledge (facts, decisions, conventions, glossary) | Per-folder `AGENTS.md`; compaction summary within one session                                                      | Nothing survives a session unless written to a file by hand. Not keyed to a project as an idea; keyed to a folder path         |
| Episodic history (what happened, when, with which agent)    | Raw session JSONL and Durable's append-only transcript                                                             | No index, no search, no cross-session summary, no link between a run and its parent. Sessions are bucketed by cwd, not project |
| Working state (current goal, open items, in-flight runs)    | Compaction summary headings (Progress, Next Steps); `todo` example stores state in tool results; Durable documents | Not shared across conversations or vendors, and tied to one session's transcript                                               |
| Growth over time                                            | Compaction only shrinks one session                                                                                | No consolidation, forgetting or promotion between layers                                                                       |
| Per-project vs global                                       | Global dir vs `.pi/` and parent folders                                                                            | No project identity separate from a path; a moved folder loses its sessions (Pi even has a dialog for it)                      |
| Vendor handoff                                              | `reset()` with a handoff note; `handoff.ts` example writes a prompt for a new session                              | Written by the same model being replaced; our design wants the host to write it from events                                    |
| Safe to inject                                              | Context files load before trust                                                                                    | A memory layer that writes files agents read is a prompt-injection channel; needs provenance and review                        |

Also relevant: Pi's own session files live under `~/.pi`, but our decision is that everything lives under `~/.workstation`. Pi Durable lets us choose storage (a SQLite file or JSONL directory), so its transcript can sit in our folder. The Pi coding agent's `PI_CODING_AGENT_DIR` and `sessionDir` settings do the same for any `pi` CLI we run. **Unverified** on the device: whether Rajesh's `~/.pi` already holds sessions we would want to import.

## Ideas for Workstation

These are suggestions for discussion, not decisions.

1. **Memory belongs to the host, as plain files plus an index.** Markdown files for what a person should be able to read and edit (preferences, project notes, decisions), under `~/.workstation`. A SQLite file beside them for the event log, search index and bookkeeping. Files are the source of truth for curated memory; the database is rebuildable. This matches what Pi, Claude Code and Codex already read (`AGENTS.md`, `CLAUDE.md`), so rendering for each vendor is a copy or an include.
2. **Use Pi's hooks as the integration points rather than patching Pi.**
    - Reading: a Durable extension adds a prompt section (for example `memory`) built from the preferences and the current project's notes, size-capped. Anything large stays out and is reached through a search tool, the way deferred tools work.
    - Writing: an `afterRun` hook starts a task that reads the run's entries and proposes memory updates. A `beforeCompact` hook can make sure what compaction is about to drop was already captured.
    - Our own run events (the normalized format agreed in the [Overview](overview.md)) feed the same task for vendor CLI runs, which Pi never sees.
3. **Separate by layer and by who may write.**
    - Instructions and preferences: owner-written or owner-approved. Small, always loaded.
    - Project knowledge: agent-proposed, reviewed in a UI queue before it is promoted. Loaded by relevance.
    - Episodic log: written only by the host from events. Never edited by agents. Searched, not loaded.
    - Working state: one document per project (goal, open items, last checkpoint), updated by the host at checkpoints. This is the core of the handoff packet.
4. **A project is an id, not a path.** Store a project record with its folders as attributes, so a renamed or second checkout does not orphan history. Pi's folder-keyed sessions are the cautionary example.
5. **Keep the compaction summary format.** Pi's Goal / Constraints / Progress / Decisions / Next / Critical Context headings are a good starting shape for our checkpoint and packet. Use a cheap model for it, as the `custom-compaction.ts` example does. Prefer rules over the event stream where they are enough.
6. **Growth needs three moves, none of which Pi has:** capture (extract from runs), consolidate (merge duplicates, summarise old episodes, keep a decision log), and expire or demote (move unused items out of the always-loaded set). Design them before the file layout, so the layout does not box them in.
7. **Treat memory as untrusted input.** Record where each item came from (run id, agent, time), keep an agent-written area apart from owner-written files, and do not let a sub-agent write into the owner's instruction files directly.
8. **Pin the Pi dependency behind our own interface.** Durable shipped 17 releases in two months with breaking changes in 9 (project notes). The memory interface (`read(project)`, `propose(items)`, `search(query)`, `packet(run)`) should be ours, with the Durable extension as one adapter.

## Open questions

- Does the memory layer run inside the single Durable writer process, or as a sibling that Durable calls? Durable allows one writer per storage and has no cross-process locking.
- Which of our own documents (decision records in `docs/discovery/decisions`) should be loaded as project memory directly?
- How large is the always-loaded set allowed to be, and who enforces it?
- Do we import existing `~/.pi`, `~/.claude`, `~/.codex` histories, or start empty? (Reading vendors' login files is ruled out by decision 0005; history files are a separate question.)
- Is a vector or embedding search needed, or are full-text search and file structure enough at our size? **Unverified**: nothing in Pi suggests embeddings; I did not measure.

## Not covered here

Claude Code's memory (separate thread), the Simon Scrapes video, and Codex and Gemini memory features. Rendering the memory for each vendor's instruction file belongs to that comparison.

## Sources

Read from the clone at `10724db`:

- `packages/coding-agent/docs/`: `configuration.md`, `sessions.md`, `session-format.md`, `compaction.md`, `skills.md`, `extensions.md`, `how-pi-works.md`, `security.md`
- `packages/coding-agent/src/core/resource-loader.ts`, `src/core/compaction/compaction.ts`
- `packages/coding-agent/examples/extensions/`: `handoff.ts`, `custom-compaction.ts`, `todo.ts`, `claude-rules.ts`
- `packages/durable/README.md`, `docs/spec.md` sections 2.1, 3, 7.2, 7.4, 8.7
- `apps/p4/plugins/prompt/project-context.ts`, `agents-files-store.ts`, `apps/p4/plugins/notes/store.ts`

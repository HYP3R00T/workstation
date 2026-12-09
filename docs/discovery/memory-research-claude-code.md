# Claude Code memory and the Simon Scrapes approach

Research for the Workstation memory layer. It follows [Memory and agent handoff](memory-and-agent-handoff.md). Nothing here is decided. Written 2026-12-09.

> **Note, 2026-12-09:** see [Memory approach](memory-approach.md). The "Worth borrowing" section proposes four layers, typed curated memory with an index, a dream-style pruning job and a start-up snapshot. That is a maintained memory layer, which the owner is leaning against. Questionable: layers 2 and 4's role, "When to write" and "Pruning". Dreaming or consolidation, if used at all, is an optional on-demand tool, off by default, to be built later as its own tool and not now. The findings about how Claude Code works stand. One fact matters for the new approach: Claude Code deletes transcripts after 30 days, so we keep our own copy.

Marks: **[official]** is from Anthropic's docs, **[3rd-party]** is a blog or summary site, **[unverified]** could not be confirmed.

## Short version

- Claude Code has two built-in memory kinds. `CLAUDE.md` files are instructions you write. Auto memory is notes Claude writes itself into plain Markdown files, with a small index loaded at start and the rest read on demand. [official]
- Everything is plain files in home dotfolders, which fits the `~/.workstation` decision. Auto memory is machine-local and per git repository.
- Simon Scrapes proposes stacking layers on top of the built-in files: a hook that injects a capped snapshot at session start, a stop hook that decides what is a durable fact after each turn, and a vector search for old material. The full recipe is in his paid community, so only the outline below is confirmed.
- For Workstation, copy the shapes (index plus topic files, typed memories, capped start-up load, on-demand reads, periodic consolidation). Do not copy the storage location or the hooks, because the host owns memory and vendors differ.

## 1. What Claude Code does (official)

Source: [How Claude remembers your project](https://code.claude.com/docs/en/memory).

### Instruction layers (`CLAUDE.md`)

Loaded in order from broad to specific, so the most specific is read last. All discovered files are concatenated, not overridden.

| Layer          | Location                                                                 |
| -------------- | ------------------------------------------------------------------------ |
| Managed policy | `/etc/claude-code/CLAUDE.md` on Linux                                    |
| User           | `~/.claude/CLAUDE.md`, plus `~/.claude/rules/*.md`                       |
| Project        | `./CLAUDE.md` or `./.claude/CLAUDE.md`, plus `.claude/rules/*.md`        |
| Local          | `./CLAUDE.local.md` (gitignored, personal)                               |
| Subdirectory   | `CLAUDE.md` in a subfolder, loaded only when Claude touches a file there |

- Files above the working directory load at launch. Guidance is under 200 lines per file.
- `@path/to/file` imports pull other files in. They do not save context, since the imported text loads with the parent.
- Rules in `.claude/rules/` can carry `paths:` frontmatter so they load only when matching files are opened.
- `AGENTS.md` is read in place of `CLAUDE.md` if there is no `CLAUDE.md`, or can be imported from one. So one source file for several vendors is already the documented pattern.
- Docs say plainly these are context, not enforcement. Hard rules belong in hooks and permission settings.

### Auto memory

- Claude writes it. Four types, stored in each file's frontmatter `type` field: `user`, `feedback`, `project`, `reference`.
- It skips anything derivable from the code or git history, and anything `CLAUDE.md` already says.
- Location: `~/.claude/projects/<project>/memory/`. `<project>` comes from the git repository, so all worktrees share one directory. Override with the `autoMemoryDirectory` setting. Off with `autoMemoryEnabled: false` or `CLAUDE_CODE_DISABLE_AUTO_MEMORY=1`.
- Layout: a `MEMORY.md` index (one line per memory) plus one file per memory, such as `user_role.md` and `feedback_testing.md`.
- Loading: the first 200 lines or 25 KB of `MEMORY.md` load at start. Topic files are not loaded at start. Claude reads them on demand with ordinary file tools.
- Upkeep: after each write to `MEMORY.md`, Claude Code checks the limits. Near the limit it reminds Claude to shorten (one line per entry, move detail to topic files, merge or drop stale ones). Over the limit it returns an error telling Claude to rewrite the index.
- When Claude writes a file that has frontmatter, Claude Code stamps a `modified` ISO timestamp so freshness is visible.
- Memory files are excluded from the transcript cleanup sweep (`cleanupPeriodDays`). They stay until edited or deleted.
- Not shared across machines or cloud environments.
- `/memory` lists the files, toggles auto memory and opens the folder.

### Subagent memory

Source: [Subagents](https://code.claude.com/docs/en/sub-agents).

- The main conversation's auto memory is not loaded into subagents (a fork is the exception).
- A subagent can have its own memory with a `memory:` frontmatter field set to `user`, `project` or `local`:
    - `user`: `~/.claude/agent-memory/<agent>/`
    - `project`: `.claude/agent-memory/<agent>/` (can be committed)
    - `local`: `.claude/agent-memory-local/<agent>/` (not committed)
- It gets the same 200 line / 25 KB `MEMORY.md` rule, plus Read, Write and Edit tools. If auto memory is off the field does nothing. `project` is the recommended default.

### Compaction

Source: [Context window](https://code.claude.com/docs/en/context-window).

- Compaction replaces the conversation with a structured summary. Project-root `CLAUDE.md`, unscoped rules and auto memory are re-read from disk and re-injected. Path-scoped rules and nested `CLAUDE.md` reload on demand.
- Up to five recently touched files are re-read, and SessionStart hooks matching `compact` run again.
- Anything said only in conversation is lost. The docs' advice: put instructions that must persist into `CLAUDE.md`.
- Auto-compact window is now configurable (`/autocompact`, an "Auto-compact window" row in `/config`). On 1M-context models the automatic setting is near 400K.

### What changed recently

From the [changelog](https://code.claude.com/docs/en/changelog) (read through 2.1.334, 1 Dec; the last part of the page was truncated, so older entries were not read):

- 2.1.334 to 2.1.337 (1 to 4 Dec): auto-compact window controls, fixes so compaction keeps tool and git context, an "Autocompact is thrashing" error that now names instruction files when they take most of the context, a `/memory` dialog fix. These are compaction and size changes. The part I read has **no new auto memory storage format**.
- 2.1.339 (7 Dec): `CLAUDE.md` imports followed by punctuation now load.
- Memory docs mention `CLAUDE_CODE_PROJECT_DIR_NAME` (needs v2.1.234 or later) to name the project directory yourself.
- **[unverified]** I did not find a dated November 2026 entry about memory. The memory page does not say when auto memory's current shape (typed files, `modified` stamps, index limit errors) arrived.

### Dreaming (consolidation)

- Anthropic is reported to have introduced "dreaming" for agent memory in a research preview, with a `/dream` command ([3rd-party report dated 6 May 2026](https://letsdatascience.com/news/anthropic-introduces-dreaming-for-claude-agent-memory-consol-32a279c9)). It is **not on the official memory page I read**, so treat its status as **[unverified]**.
- A third-party reading of the early "autoDream" feature ([finisky.github.io](https://finisky.github.io/en/claude-code-auto-dream), April 2026, written from outside): it runs when 24 hours and 5 sessions have passed and no other run holds a lock. A sub-agent orients itself, gathers signal, merges and fixes memories (relative dates become absolute), then prunes the index to under 200 lines. It only edits inside the memory folder. **[3rd-party]**
- This is the most useful pattern to borrow. See section 4.

## 2. Simon Scrapes

Channel `@simonscrapes`. His full memory material is behind a paid Skool community, so this section only has what public summaries show. No transcript was read.

Two videos matter. Neither is from November or December. Both predate the date window you gave, and I found no newer memory video.

### "Every Claude Code Memory System Compared" (23 April 2026)

Source: [MurmurCast summary](https://murmurcast.com/summaries/simon-scrapes/every-claude-code-memory-system-compared-so-you-don-t-have-to), [digifella note](https://digifella.github.io/ai-wiki/lab-notes/2026-04-25-Claude-Code-Memory-Systems-Improving-AI-Recall-and-Mitigating-Context-Rot). Both **[3rd-party]**.

Six levels, meant to be stacked as needs grow, not competing:

1. Built-in: `CLAUDE.md` under about 200 lines plus auto memory.
2. Structured memory files (`general.md`, `domain/<topic>.md`, `tools/<tool>.md`) with a **SessionStart hook that injects the index** each session. Claude can reorganise, delete empty files, resolve open threads and add cross-references.
3. MemSearch: vector search, with a UserPromptSubmit hook injecting the top three matches. Preferred over Claude-mem, which depends on Claude choosing to call an MCP tool.
4. Mem Palace: verbatim conversation storage, silent hooks at session end and before compaction.
5. Knowledge base: Karpathy's "LLM wiki" pattern, a raw sources folder plus a wiki Claude maintains, often viewed in Obsidian.
6. Cross-tool: Open Brain, a Postgres database you own behind an MCP server. Mem0 and similar are hosted.

His advice: beginners use level 1, most people add level 2 and stop, levels 3 to 6 are for months of accumulated context or several tools. He runs up to level 3 himself.

### "Claude Code Agentic OS… It Remembers Everything" (19 June 2026)

Source: [VideoHighlight](https://videohighlight.com/v/F4At4St1iH8), [Rundown](https://getrundown.xyz/v/F4At4St1iH8), [Geeky Gadgets](https://www.geeky-gadgets.com/claude-code-agentos-memory-upgrade/) (22 June). All **[3rd-party]**.

His own build, combining ideas from Hermes, Memsearch/Memarch and GBrain:

- **Session start:** a hook loads a capped "frozen snapshot" of soul, user, memory and today's context. The cap exists to prevent context rot.
- **After each turn:** a stop hook decides whether a durable fact (decision, price change, preference) goes into `memory.md`, checking for duplicates first. The conversation also goes into long-term searchable storage.
- **Retrieval:** check the short-term snapshot first. If that is not enough, hybrid vector and keyword search, rerank the top 5 to 10, and answer citing file, line and date. It should say when it cannot find something.
- **Storage:** local PGLite with pgvector, after dropping Memarch (hard to set up on Windows, needs a cloud account). Hosted Postgres with row-level security (system, team, client, private tags) is planned for teams and was unfinished at the time.
- Pruning is not described in any summary I could read. **[unverified]**

Conflict between sources: VideoHighlight mentions PGLite, Rundown does not. Treat details as approximate.

## 3. Comparison

| Question                  | Claude Code built-in                               | Simon's build                                            |
| ------------------------- | -------------------------------------------------- | -------------------------------------------------------- |
| Who decides what to write | Claude, mid-session, by type rules                 | A stop hook after every turn, with a duplicate check     |
| Start-up load             | `MEMORY.md` index, 200 lines or 25 KB              | Capped frozen snapshot, injected by a hook               |
| Reading older material    | Claude opens topic files when it chooses           | Snapshot first, then hybrid vector search with citations |
| Storage                   | Markdown files per project in `~/.claude/projects` | Markdown plus a local Postgres with vectors              |
| Pruning                   | Size warnings, plus dreaming if available          | Not shown publicly                                       |
| Sharing                   | None (machine-local)                               | Planned, with row-level security                         |
| Vendor lock               | Claude only                                        | Claude only (hooks)                                      |

Where his criticism of the built-in is fair: Claude may not look at a topic file unless the index line is clear, and nothing records where a fact came from. Where it is weaker: the vector store adds a database and indexing cost that plain files with a good index may not need until memory is large. His own advice says most people should stop at level 2.

## 4. Worth borrowing for Workstation

These are suggestions, not agreed.

**Layers.** Keep four, each a plain Markdown folder under `~/.workstation` (exact paths are for the layout discussion):

1. Instructions, written by you, one source rendered to `CLAUDE.md`, `AGENTS.md` and so on. Global, then per project, then per studio.
2. Curated memory, written by agents through the host. Typed (`user`, `feedback`, `project`, `reference`), one file per memory, with a small index.
3. Event log and checkpoints, written by the host from the agent event stream (already proposed in the handoff doc). Raw and append-only.
4. Optional search index over layers 2 and 3. Build it only when the index stops being enough. Keep it rebuildable from the files.

**File format.** Copy the built-in one: Markdown with frontmatter `name`, `description`, `type`, `modified`, plus our own `source` (which run or event produced it) and `scope` (global, project, studio). Citations to `source` give Simon's "cite the file and date" for free. Make `modified` host-written.

**When to read.** Load only a capped index at start of every run (use the 200 line / 25 KB shape as a starting limit, since it is tested). Put the handoff packet next to it. Everything else is read on demand. Re-inject from disk after any compaction or handoff, as Claude Code does, so memory never depends on one agent's context.

**When to write.** Two paths. The host writes events and checkpoints with no model call. Durable facts go through a small write step that checks for duplicates against the index first (Simon's stop-hook idea). Make it work from our normalized event stream, not vendor hooks, so Codex or Gemini runs get it too.

**Pruning.** Borrow the dream loop as a host job: run on a gate (time since last run plus number of sessions), under a lock, edit only the memory folder, merge duplicates, turn relative dates into absolute ones, drop stale pointers, rewrite the index under the cap. Keep history in git or a trash folder so a bad consolidation can be undone, since the third-party description says dreaming can empty files.

**Subagents and vendors.** Claude Code keeps subagent memory separate from the main memory. We should keep a per-agent scratch area but promote durable facts to shared memory through the host. Never write into a vendor's own memory folder (see decision 0005 on login files) or rely on it. It can be read as input at most.

**Skip for now.** The SQL database, vector search, team row-level security and Mem Palace style verbatim storage. Revisit when the index can no longer hold what we need.

## 5. Open items

- Confirm whether dreaming is released and how it is configured. The official memory page does not mention it.
- Read the rest of the changelog (the page was truncated after 2.1.334) and look for November entries.
- Check whether Claude Code's `memory` hooks or SDK let a host observe auto memory writes, so they can be mirrored.
- The Skool material is paid. If you want more detail on his write rules and pruning, it needs your own access.

## Sources

- [How Claude remembers your project](https://code.claude.com/docs/en/memory) (official)
- [Context window](https://code.claude.com/docs/en/context-window) (official)
- [Subagents](https://code.claude.com/docs/en/sub-agents) (official)
- [Changelog](https://code.claude.com/docs/en/changelog) (official, partial read)
- [MurmurCast summary of "Every Claude Code Memory System Compared"](https://murmurcast.com/summaries/simon-scrapes/every-claude-code-memory-system-compared-so-you-don-t-have-to)
- [digifella note on the same video](https://digifella.github.io/ai-wiki/lab-notes/2026-04-25-Claude-Code-Memory-Systems-Improving-AI-Recall-and-Mitigating-Context-Rot)
- [VideoHighlight: "Agentic OS… It Remembers Everything"](https://videohighlight.com/v/F4At4St1iH8)
- [Rundown notes on the same](https://getrundown.xyz/v/F4At4St1iH8)
- [Geeky Gadgets on AgentOS](https://www.geeky-gadgets.com/claude-code-agentos-memory-upgrade/)
- [finisky: how auto dream works](https://finisky.github.io/en/claude-code-auto-dream)
- [Let's Data Science on dreaming](https://letsdatascience.com/news/anthropic-introduces-dreaming-for-claude-agent-memory-consol-32a279c9)

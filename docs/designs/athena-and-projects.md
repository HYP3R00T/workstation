# Athena and projects

Athena is the owner's coordinator above every project. Each project has a coordinator of its own, which starts workers; the owner reads it as the project's Lead everywhere, and "coordinator" stays in the code, the API and the profile files. The owner can talk to any of them. Their profiles are in `apps/core/src/profiles`; what they may do with Workstation itself is in the admin tools, `apps/core/src/builtins/admin`.

## Who does what

- **Athena** answers where things stand, makes small changes herself, and hands bigger work to a project's coordinator with `admin_delegate`.
- **A coordinator** looks things up itself and gives every task that changes something to a worker. It reports with `admin_update_project`, which posts the update to Athena's chat without starting her turn.
- **A worker** does one task and ends with a report.

**Admin mode** (Preferences) is how far the admin tools may go: off, inspect, organize, settings or full. A call that needs more asks the owner on a card, and a yes raises the mode.

## Who said what

Every message carries who sent it, how far it is trusted and why it arrived, so another agent's request is never taken for the owner's approval (`packages/protocol/src/provenance.ts`, `apps/core/src/provenance/envelope.ts`).

| Sent by                                        | Trust    |
| ---------------------------------------------- | -------- |
| The owner                                      | `owner`  |
| Another agent: a delegation, a worker's report | `peer`   |
| Core, a schedule, a studio                     | `system` |

Core decides these; no client can set them. Only the owner's own words approve a step. When a coordinator passes work on with `forwardOwnerRequest`, Core attaches the owner's exact words, which approve what they say and nothing more.

The model gets each message in an envelope with these facts. Anything in the text that looks like an envelope is escaped, so nobody can fake one.

## What they know

- **Briefing.** Before every answer Core adds a short summary of the state: projects, running work, questions waiting, the Inbox. It uses no model and is at most 2,000 characters.
- **A project** has `notes.md`, which every conversation in it reads, and `lead.md`, how its coordinator runs it, in `projects/<name>/`.
- **Search.** `search_conversations` finds what the owner and the agents said, never what tools printed. Every agent has it for its own project, Athena for everything, and the palette and the thread list search the same index and open at the line. Its index can be deleted at any time.
- **Learning.** Core has the background model read a finished turn of a coordinator for things worth noting. A new note is kept at once and can be undone in the Inbox; dropping one waits for the owner.

Athena's files are in `coordinator/` in the owner's folder. The files are the truth, and Core reads them before each answer.

| File           | What it holds                                                                             |
| -------------- | ----------------------------------------------------------------------------------------- |
| `persona.md`   | Her name, voice and focus                                                                 |
| `operating.md` | How she works: a copy of `profiles/athena.md` that takes Workstation's updates by a merge. Where both changed the same lines both stay, and Athena is asked to tidy them |
| `notes.md`     | One fact per line, at most 4,000 characters, always in her prompt                         |
| `topics/*.md`  | Details, read when a task needs them                                                      |

## The work ledger

One row per piece of work: its project, who has it, its state, its result, and afterwards its model, tokens and how well it went (good, ok, redo, failed). Handing work out makes a row and the report settles it. Whether a row waits for the owner is read from the open questions, not stored. Athena moves rows with `admin_work`; the owner sees them in the Inbox. The last seven days by kind of work and model are on the Usage page and in the briefing.

## Developing Workstation from inside it

The rules for agents are in [AGENTS.md](../../AGENTS.md). The mechanism:

- **Dev worktree.** A project with Dev worktree on has one worktree per repository beside its folder, `<folder>-dev` on the branch `dev`. Its workers take turns there and each turn first takes in the main branch's new commits. The folder the owner works in is not changed.
- **Several at once.** Off by default, per project. A worker that finds the dev worktree taken gets one of its own, `<folder>-dev-<n>` on the branch `worker/<n>`, made from `dev`. When it reports, Core waits for the dev worktree, merges the branch into `dev` and removes the worktree. After a conflict nothing is merged, and the report names the files so the Lead can have the worker settle them. A worktree with uncommitted or unmerged work is never removed. This needs a dev worktree, so it does nothing while `dev` is checked out in the project's folder itself (`worktrees/worker-trees.ts`, `conversation/host/worker-places.ts`).
- **Preview.** `scripts/preview.ts` starts a second Core from the code it is run in, on port 7531, with a copy of the owner's data. Unfinished turns and schedules are not repeated. Projects' folders are the real ones, so an agent working in a preview changes real files. One that an agent starts has none of the sign-ins and secrets ([Safety](safety.md)).
- **Merge.** `admin_merge` runs `scripts/merge-dev.ts`, and only on the owner's request. It merges in a temporary worktree, runs every check, puts the change through a pull request when the main branch has a remote, takes a snapshot of the conversation store, moves the main folder forward, and restarts Core. When Core does not come back healthy, the store and the branch are put back. Each run is written to `core/merges.jsonl`, from which Core settles the ledger row, also after a crash.

`mise run restart` and Update now use the same safe restart (`apps/core/src/lifecycle/swap.ts`). `mise run ws` talks with Athena from a terminal.

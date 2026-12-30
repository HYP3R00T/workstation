---
title: How Athena and projects work
description: The coordinators, who said what, their files and memory, the work ledger, and developing Workstation from inside it.
order: 6
---

How to use it: [Athena, Leads and workers](../use/athena.md) and [Questions and the Inbox](../use/questions.md). This page is about how it is made.

Athena is the owner's coordinator above every project. Each project has a coordinator of its own, which starts workers; the owner reads it as the project's Lead everywhere, and "coordinator" stays in the code, the API and the profile files. The owner can talk to any of them. Their profiles are in `apps/core/src/agent/profiles`; what they may do with Workstation itself is in the admin tools, `apps/core/src/agent/builtins/admin`.

## Who does what

- **Athena** is the owner's assistant: she works out what they mean, looks into files and logs herself, says what to do next, brings ideas, and keeps Workstation in order. Changes and long work she hands on with `admin_delegate`, to a project's coordinator or to a conversation of its own, with what she found.
- **A coordinator** answers what a look settles and gives everything else to a worker, a thread of its own under the project. A follow-up goes to the worker that has the work, anything else to a new one beside it. It reports with `admin_organize`, which posts the update to Athena's chat without starting her turn.
- **A worker** does one task and ends with a report.
- **An agent of the owner's** can work for Athena and watch one area, such as mail and calendar. It then has one lasting conversation outside every project and, if it starts by itself, a schedule (`conversation/workers/team.ts`). She starts and ends it with `admin_organize`, on a card; the owner gives it a schedule under Preferences, Agents (`PUT /api/agent-defs/schedule`), where the press is the yes. Only then she hands it work with `admin_delegate` and its name. Deleting its file ends it. What a run finds and what it did with her work wake her as a project's report does; an answer of "Nothing new" (`base/shared/nothing-new.ts`) wakes nobody. Her briefing names each with its area, its times and its last look.

Athena and a coordinator never wait, so that the owner can always reach them. Whatever they start runs behind the turn (`workers.behind`), waiting for it is refused, and its report wakes them. While it runs they count as free: `runs.busy` leaves out the task that brings the report, and `runs.unfinished` has it, for what must know that more is to come.

**Admin mode** (Preferences) is how far the admin tools may go: off, inspect, organize, settings or full. A call that needs more asks the owner on a card, and a yes raises the mode; a merge is refused below organize.

## Who said what

Every message carries who sent it, how far it is trusted and why it arrived, so another agent's request is never taken for the owner's approval (`packages/protocol/src/conversation/provenance.ts`, `apps/core/src/base/provenance/envelope.ts`).

| Sent by                                        | Trust    |
| ---------------------------------------------- | -------- |
| The owner                                      | `owner`  |
| Another agent: a delegation, a worker's report | `peer`   |
| Core, a schedule, a studio                     | `system` |

Core decides these; no client can set them. Only the owner's own words approve a step. When a coordinator passes work on with `forwardOwnerRequest`, Core attaches the owner's exact words, which approve what they say and nothing more.

The model gets each message in an envelope with these facts and, for what is sent to a conversation, the time on this computer's clock. That is all an agent knows of the date. It stands in the message and not in the instructions, which would otherwise change with every turn and be paid for anew. Anything in the text that looks like an envelope is escaped, so nobody can fake one.

## What they know

- **Briefing.** Before every answer Core adds a short summary of the state: projects, running work, questions waiting, the Inbox. It uses no model and is at most 4,000 characters: with many projects their status notes get shorter, so that questions and tasks still fit. Each project's folder is in it, so that Athena can look there at once. A project's coordinator also reads there how the newest work of a [studio's buttons](studios.md#working-together) ended.
- **A project** has `notes.md`, which every conversation in it reads, and `lead.md`, how its coordinator runs it, in `projects/<name>/`.
- **Search.** `search_conversations` finds what the owner and the agents said, never what tools printed, and with it the notes and text documents of a project (`computer/search/pages.ts`). Every agent has it for its own project, Athena for everything. The palette searches the same index and opens at the line; it also finds the notes and documents of every project, by name and by content, and shows them to read. Words that say nothing, such as in "that talk about caching", are left out, and what has all the words comes before what has some. Its index can be deleted at any time.
- **Search by meaning** is off until the owner switches it on in Preferences, Conversations. The switch gets one pinned file of 30 MB, potion-base-8M, and nothing is sent anywhere when searching. It is a table with a vector for each word piece, so it needs no package and no graphics card, and finds "keeping copies" for "caching". It reads English only and is weaker than a full model: published retrieval scores are 31 against 43 for all-MiniLM-L6-v2, which would need some 470 MB of packages. That is why it adds to the search by words and does not replace it (`computer/search/vectors.ts`).
- **Learning.** A small model reads each finished turn of a coordinator for things worth noting, and reviews of past work propose changes: [Learning](learning.md).

Athena's files are in `coordinator/` in the owner's folder. The files are the truth, and Core reads them before each answer. The owner changes them by asking, or in their editor: `admin_self` opens one there. It opens only Markdown files in Athena's folder and the projects' folders beside it, and never a folder, because an editor may run what a folder's own settings say and agents can write there.

| File           | What it holds                                                                             |
| -------------- | ----------------------------------------------------------------------------------------- |
| `role.md`      | Her name, voice and focus. It was `persona.md` until 2026-12-30, and Core renames an old one |
| `operating.md` | How she works: a copy of `agent/profiles/athena.md` that takes Workstation's updates by a merge. Where both changed the same lines both stay, and Athena is asked to tidy them |
| `notes.md`     | One fact per line, at most 4,000 characters, always in her prompt                         |
| `topics/*.md`  | Details, read when a task needs them                                                      |

## Tasks and parked ideas

One list of the owner's own (`agent/tasks/tasks.ts`, `settings/tasks.json` in their folder): tasks they decided on, and ideas parked for later, which have no date. Each keeps the project it belongs to and the conversation it came from. The owner changes it on Home; Athena with `admin_tasks`, when they say "park this" or ask what they parked. She adds only what they said themselves, and the newest of both are in her briefing, so she can offer an idea when nothing needs them. A Lead does not have the tool.

**The daily brief** (`conversation/coordinators/daily-brief.ts`): once a day, the first time Core runs after five in the morning, the background model orders what needs the owner, says where to start and why, and suggests at most three tasks from what the owner said in the last three days, each with the conversation it is from. It is one short call, on Claude Code as on pi, and is left out at a spending limit or while the background model is off. A suggestion becomes a task only when the owner presses Add; one turned down is not suggested again. Home orders by rules of its own without it: what came after the brief keeps its place by those, and the brief's words show only while what they name comes first.

It is apart from the work ledger: the ledger is what agents were given, this is what the owner has in mind. What is finished goes from the list after a week.

## The work ledger

One row per piece of work: its project, who has it, its state, its result, and afterwards its model, tokens and how well it went (good, ok, redo, failed). Handing work out makes a row and the report settles it. Whether a row waits for the owner is read from the open questions, not stored. Athena moves rows with `admin_work`; the owner sees them in the Inbox. The last seven days by kind of work and model are on the Usage page and in the briefing.

Core checks a worker's report against its tool calls: whether it was committed or pushed, and whether tests or checks passed. A claim that nothing shows sends the worker back once, and after that its parent reads what is missing. A decision model reads both where one is connected, else the background model does, in one call: most often about 4,000 tokens, and 12,000 for a long job. It is left out at a spending limit. Where the decision model is not sure, or neither answers, words and commands are matched, which misses claims in other words. The matching is in `conversation/workers/grade.ts`.

## Developing Workstation from inside it

The rules for agents are in [AGENTS.md](../../AGENTS.md). The mechanism:

- **Dev worktree.** A project with Dev worktree on has one worktree per repository beside its folder, `<folder>-dev` on the branch `dev`. Its workers take turns there and each turn first takes in the main branch's new commits. The folder the owner works in is not changed.
- **Several at once.** Off by default, per project. A worker that finds the dev worktree taken gets one of its own, `<folder>-dev-<n>` on the branch `worker/<n>`, made from `dev`. When it reports, Core waits for the dev worktree, merges the branch into `dev` and removes the worktree. After a conflict nothing is merged, and the report names the files so the Lead can have the worker settle them. A worktree with uncommitted or unmerged work, or with files that `.gitignore` names, no build makes again and nobody brought there, is never removed (`computer/worktrees/worker-trees.ts`, `conversation/workers/worker-places.ts`).
- **What a new worktree gets.** The project's `newWorktree` names files to copy and one command to run (`computer/worktrees/prepare.ts`). It happens while the worker has its turn, before it starts. Git itself finds the files, so only what it ignores inside the project's folder counts. No link is followed and nothing is overwritten. Copying and the command run in the fence, or in the project's sandbox, and the command has ten minutes. Whatever fails, the worker starts, and its instructions say what was copied, what ran and what failed (`checkoutNote`). A note in git's own folder for the worktree (`workstation-ready.json`) keeps with which settings that was done, so it is done once, and again when they change. It also has the size and time of every ignored file that was there from the start: these do not keep a finished worktree, unless somebody changed them. Agents cannot set it: `admin_organize` does not have it, and the change is on record. On Claude Code there is none of this, as its helpers get no worktree.
- **`dev` in the owner's folder.** Then there is no dev worktree to share, and that folder is where work comes together: every worker gets a worktree of its own, one after the other or all at once by the same choice, and its commits are merged into the folder. Conflicts are found before the merge, so they never show there. What the owner has uncommitted stays; where a merge would touch it, git refuses and the report says so.
- **Trying it.** Athena starts [Workstation Dev](development.md#workstation-dev) with `admin_dev`, looks at the change with her browser, and gives the owner its address. It runs live from the dev worktree, or else from the development folder, on data of its own. Everyone uses the same one: the owner's `mise run dev:web` and `admin_dev` start what does not run yet and leave the rest as it is.
- **Merge.** `admin_dev` (merge) runs `apps/core/src/cli/merge-dev.ts`, and only on the owner's request. With a remote it first gives dev its [next version](releases.md#versions). It merges in a temporary worktree in `~/.cache`, runs the type check and the build, puts the change through a pull request when the main branch has a remote, and moves the main branch here forward. It waits for the pull request's checks, which have the tests, also when GitHub begins them late. What the owner runs does not change.
- **Update.** What the owner runs is an [installed app](data-and-settings.md#the-installed-app) that agents can only read. `admin_dev` asks on a card to move it to a finished commit.
- **Both with one yes.** A merge with `update` asks on one card, which names the commit and what it brings, and says in the agent's words what changed. The merge stops when dev is no longer at that commit. The update follows only when the merge holds exactly what that commit does. When main had something more, the merge stands and the update needs a card of its own.
- **A stable version.** Athena makes it on dev and writes its changelog ([how](releases.md#a-stable-version)). `admin_dev` (release) then shows the owner that text on a card, always, and their yes merges that commit and nothing else. A merge without it refuses a stable version. Nothing is asked while publishing is off.
- **Hearing how it went.** Both run apart from Core and write to `core/merges.jsonl` and `core/updates.jsonl`. Core reads these, settles the ledger row and starts a turn for the agent that asked, also after the restart or when the program was cut off (`conversation/workers/merge-recovery.ts`). So Athena waits for nothing and checks the new version herself.

`workstation chat` talks with Athena from a terminal. A card that comes up can be answered there once the owner allowed that terminal in the app ([Safety](safety.md#the-cards)); until then it is answered in the app.

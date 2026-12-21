# Athena as steward

What Workstation borrows from Delilah (Rajesh's brother's agent, Claude Code wrapped in a persona, memory, hooks and tmux) so that Athena can run the owner's system: know where everything stands, do small things herself, hand work out and follow it, remember, improve herself, and change Workstation's own code without breaking the running one. Decided by Rajesh on 2026-12-21 ("give her the capability, give her the mechanism... all the bells and whistles"). We keep our own loop on pi, any provider; we borrow the structure, not the wrapper.

Each section says what was built, where, and its limits. The parts reuse what exists: admin tools, the schedule builtin, reports, questions, the Inbox, the folder lock and Durable.

## 1. A briefing every turn

Core adds a short "State now" block to Athena's prompt and to each project coordinator's (a Lead), last in the state layer, before every answer. It is built from what Core holds, with no model call: each project with its coordinator's state and status note, what is running or waiting on the owner, the open work in the ledger, questions waiting for the owner and the unread Inbox. A Lead gets the same for its own project, without the Inbox. It is capped at 2,000 characters and cut with a note when longer.

Code: `apps/core/src/conversation/briefing.ts`, passed into `instructionLayers` (`workspace.ts`) by the host. Durable resends only the changed section, and the briefing is last, so the parts before it stay cached.

## 2. Small actions

Athena and Leads now have `read` and `bash` on by default; `write` and `edit` start off. All four stay switchable per conversation, as every tool is. The prompt rule, in `athena.md` and `coordinator.md`: do quick looks yourself (read a file, `rg`, `git status`, a log); hand off anything long-running or anything that changes files or state. Athena without folders of her own now works in the Workstation folder (`~/Workstation`), so her file and shell tools have somewhere to run.

## 3. The work ledger

One row per piece of work: title, project, who has it (`athena`, `lead`, `worker`, `owner`), the conversation doing it, who asked, its state (`queued`, `running`, `waiting_on_owner`, `blocked`, `done`, `failed`), a result line, the Athena handoffs it carries and its times. Rows live in the workspace document, beside the Inbox, the questions and the notes: that is Core's pattern for what it tracks, it commits with the rest of the workspace and reaches every screen without a new store. Open rows are always kept, and the newest 200 finished ones.

- `admin_delegate` makes a row for the project's Lead (or the standalone conversation); a follow-up moves the same row back to running.
- A Lead's report (`admin_update_project` with `report`) settles the row of its handoff: done, or blocked with the reason.
- A worker a coordinator starts gets its own row; its report settles it: answered is done, questions is blocked, stopped is failed.
- `waiting_on_owner` is not stored: a running row reads it while a question for the owner waits on its handoff or conversation.
- Athena (and a Lead, for its project) reads and moves rows with `admin_work` (list, add, update). The owner sees them in the Inbox's Work tab, where Done moves a row along (`PATCH /api/work/:id`). The briefing lists the open rows.

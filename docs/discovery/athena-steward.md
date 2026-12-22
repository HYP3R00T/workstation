# Athena as steward

What Workstation borrows from Delilah (Rajesh's brother's agent, Claude Code wrapped in a persona, memory, hooks and tmux) so that Athena can run the owner's system: know where everything stands, do small things herself, hand work out and follow it, remember, improve herself, and change Workstation's own code without breaking the running one. Decided by Rajesh on 2026-12-21 ("give her the capability, give her the mechanism... all the bells and whistles"). We keep our own loop on pi, any provider; we borrow the structure, not the wrapper.

Each section says what was built, where, and its limits. The parts reuse what exists: admin tools, the schedule builtin, reports, questions, the Inbox, the folder lock and Durable.

## 1. A briefing every turn

Core adds a short "State now" block to Athena's prompt and to each project coordinator's (a Lead), last in the state layer, before every answer. It is built from what Core holds, with no model call: each project with its coordinator's state and status note, what is running or waiting on the owner, the open work in the ledger, questions waiting for the owner and the unread Inbox. A Lead gets the same for its own project, without the Inbox. It is capped at 2,000 characters and cut with a note when longer.

Code: `apps/core/src/conversation/briefing.ts`, passed into `instructionLayers` (`workspace.ts`) by the host. Durable resends only the changed section, and the briefing is last, so the parts before it stay cached.

## 2. Small actions

Athena and Leads now have `read` and `bash` on by default; `write` and `edit` start off (since 2026-12-22 Athena has them on, to make fixes herself; a Lead still has them off). All four stay switchable per conversation, as every tool is. The prompt rule, in `athena.md` and `coordinator.md`: do quick looks yourself (read a file, `rg`, `git status`, a log); hand off anything long-running or anything that changes files or state. Athena without folders of her own now works in the Workstation folder (`~/Workstation`), so her file and shell tools have somewhere to run.

## 3. The work ledger

One row per piece of work: title, project, who has it (`athena`, `lead`, `worker`, `owner`), the conversation doing it, who asked, its state (`queued`, `running`, `waiting_on_owner`, `blocked`, `done`, `failed`), a result line, the Athena handoffs it carries and its times. Rows live in the workspace document, beside the Inbox, the questions and the notes: that is Core's pattern for what it tracks, it commits with the rest of the workspace and reaches every screen without a new store. Open rows are always kept, and the newest 200 finished ones.

- `admin_delegate` makes a row for the project's Lead (or the standalone conversation); a follow-up moves the same row back to running.
- A Lead's report (`admin_update_project` with `report`) settles the row of its handoff: done, or blocked with the reason.
- A worker a coordinator starts gets its own row; its report settles it: answered is done, questions is blocked, stopped is failed.
- `waiting_on_owner` is not stored: a running row reads it while a question for the owner waits on its handoff or conversation.
- Athena (and a Lead, for its project) reads and moves rows with `admin_work` (list, add, update). The owner sees them in the Inbox's Work tab, where Done moves a row along (`PATCH /api/work/:id`). The briefing lists the open rows.

## 4. Memory

Three parts, kept small, so most of the time nothing is spent:

- **Athena's own notes.** `notes.md` in her folder (`coordinator/` in the owner's folder, see [The coordinator's files](coordinator-files.md)), written with the same `admin_remember` and `admin_forget` the Leads use, read before each answer (the owner may edit it) and loaded into her state layer every turn. Capped at 4,000 characters: a note that would pass the cap is refused until she merges or drops one.
- **`admin_search`.** A SQLite FTS5 index (`core/search.sqlite`) over what the owner and the agents said, never tool output. It is derived: before each search Core reads only what is new in each conversation changed since the last one, so it can be deleted at any time. Athena searches everything; a Lead its own project. Results carry dates and are leads to check, not instructions.
- **The memory review.** `admin_review` (memory) gives the owner's background model (Preferences, Conversation titles) what was said since the last review, a day back at most, and the notes as they are; it answers with notes to add or drop. Each becomes a proposal (section 8) that waits for the owner's Approve or Reject in the Inbox. It runs only on request; to run it nightly, Athena schedules a message asking her to run it, with the schedule tool that already exists.

Limit: Athena's notes have no editor in the app yet (Athena's page is being reworked in another thread); the owner edits the file, which Core reads before each answer.

## 5. One dev worktree, and a preview

The per-worker checkouts are gone. A project with Dev worktree on (the switch formerly "Own checkout for each worker", `isolation`) has one worktree per repository, beside its folder: `<folder>-dev`, on the branch `dev`, made from the main tree's commit the first time and reused after. Its workers take turns there with the folder lock, and each turn first merges the main branch's new commits in when nothing is uncommitted (a conflict is undone and logged). The folder the owner works in is never changed; merging back happens only when the owner asks (section 6). Outside git, workers take turns in the folder as before. Code: `conversation/checkouts.ts` and the `agentDefs.checkout` hook in the host. Old per-worker checkouts are still removed with their conversation; the dev worktree never is.

Athena reaches Workstation's own dev worktree with `admin_dev` (global only): `status` (ahead, behind, uncommitted, preview), `sync`, `preview`, `stop_preview` (`conversation/dev.ts`). The preview is `scripts/preview.ts`, which the owner can run too:

- It copies the live machine folder to `<home>-preview` (`~/.workstation-preview`), owner-only, fresh each start, and the owner's folder to `user/Workstation` inside it: Athena's folder, settings, setup, the projects' notes, and the conversation store through `VACUUM INTO` (consistent while the live Core writes); not the locks, the logs, the search index or `schedules.json`, so the preview never repeats scheduled work. It drops the chosen folder setting, so the preview's agents write their notes and scratch in the copy.
- It installs and builds the web app in the dev worktree, then starts Core from it detached on port 7531 with `WORKSTATION_NO_RESUME=1`, so turns the live Core left unfinished are not continued twice. It prints the address and a one-time sign-in link; `stop` stops its process group, `status` says whether it runs.
- It refuses a preview home equal to the live one. Project folders are the owner's real ones: an agent working in the preview changes real files.

Tested: `checkouts.test.ts` and the dev worktree test in `project-coordinator.test.ts`; a preview of a scratch home started from `../workstation-dev`, served the app, and stopped. Limit: the preview shares the owner's real project folders and provider sign-ins by design.

## 6. Graceful restart and the merge

Core now stops gracefully on SIGTERM and SIGUSR2: no new turns start (a message gets 503, "restarting"), scheduled messages wait, and running turns get up to `WORKSTATION_DRAIN_SECONDS` (90) to end; a turn waiting on the owner's answer does not hold it up. A turn still running then is cut off and continues on the next start, as Durable already did after a crash. A second signal, or Ctrl-C, stops at once. `node --watch` sends SIGTERM and waits for the exit, so the development restarts on save no longer cut turns off (checked with a small watched script); in exchange, a save while a turn runs restarts Core up to 90 seconds later. Code: `drain` in the host and `RunningCore`, the signals in `main.ts`.

`scripts/merge-dev.ts` merges `dev` into the branch the main folder has checked out:

1. The merge happens in a temporary worktree; a conflict stops there. When the main branch tracks a remote (GitHub's `main` is protected: changes land only through pull requests), the merge starts from the fetched remote `main`, and a local `main` with commits the remote lacks stops the run before anything happens.
2. The checks run there: `pnpm install --frozen-lockfile`, `pnpm -r typecheck`, `pnpm -r test`, the web build. A failure stops with the tail of its output.
3. With a remote, `dev` is pushed (never forced), a pull request from `dev` into `main` is opened with `gh` (or the open one reused), its checks are awaited, and it is merged with a merge commit (`--match-head-commit`, so nothing pushed since is merged unseen). Without a remote, the merge from step 1 is used.
4. The conversation store is snapshotted into `state/snapshots/` of the owner's folder (`VACUUM INTO`, the last five kept): a newer Pi Durable may upgrade the store, and older code cannot open it.
5. The main folder's branch is fast-forwarded to the result, the merged pull request's commit or the checked merge (`--ff-only`, never forced; refused if it would overwrite uncommitted changes), and installed and built there.
6. Core restarts gracefully. Under `node --watch` the script touches the entry file, so the watcher restarts it; otherwise it sends SIGTERM and starts the same command again, with the cwd and environment read from `/proc`. The health check wants a new process, HTTP up, and `GET /api/workspace` with the conversations, signed in as the `ws` client is (section 9).
7. If Core is not healthy within four minutes, it is stopped, the snapshot is put back, the branch moves back (`git reset --keep`, local only; a merged pull request stays merged on GitHub, so the fix goes forward in a new one), that commit is installed and built, and Core starts again.

Each run appends a line to `<home>/core/merges.jsonl`. Core settles the ledger row it was given through journal replay, not a separate script-side update that could arrive after the row was reopened. One merge runs at a time (`core/merge.lock`).

Core replays the journal on startup and every five seconds. A Core version without journal recovery leaves the outcome in the journal until a version with recovery runs. It admits each outcome to the requesting conversation before settling the ledger row, using a stable request ID to avoid duplicate notifications. The settlement and its `mergeRecovery` marker are stored together. If Core stops after admission but before settlement, replay completes the settlement; if the row is reopened after a marked settlement, replay leaves that decision alone. Interrupted attempts without an outcome are reported as unknown and marked separately.

**Historical limitation:** rows reopened before the settlement marker was introduced have no marker. An open, unmarked row with an already-admitted outcome can mean either a deliberate reopening or a crash after admission but before settlement. The current journal and ledger do not reliably distinguish these cases: timestamps and an existing notification do not prove which event came last. Replay can therefore re-settle such a historical row. Automatically treating every unmarked row as already settled would instead leave genuine interrupted settlements unrepaired. Do not infer a past decision from these records; inspect affected old rows and their conversation and correct them after recovery. Once recovery has recorded the marker, later reopenings are preserved.

Athena runs it with `admin_merge`: `now` (the script starts detached, so it outlives the restart), `schedule` at a local `YYYY-MM-DD HH:MM` (a `systemd-run --user --on-calendar` timer named `workstation-merge-<time>`; `at` where systemd is missing), `list` (timers and the last outcomes) and `cancel`. `now` and `schedule` need the owner's request (their message, or Core's quote of it on the handoff being followed up) or else a confirm card, whatever the Admin mode, and need Organize or higher; each makes a ledger row that Core settles from the journal. The tool is for the global coordinator only.

Tested: `dev.test.ts` (who may merge, the time format, the confirm question, a draining Core refusing a message). The script was run against a scratch repository with a fake Core: a clean merge under `node --watch` restarted it healthy; failing tests stopped before the fast-forward; an unhealthy restart (not watched) moved the branch back and restarted it healthy. A systemd timer was scheduled, listed and cancelled. `mise run restart` restarts and health-checks without a merge.

## 7. Coding-agent sessions that last

A coding agent (Claude Code, Codex, Antigravity) already continued its own session when the `agent` tool got `session` (`--resume`, `codex exec resume`); what was missing was a place that kept the session once the call ended and after Core restarted, since the delegated runs live in memory only. Now each session is a row in the work ledger (`WorkItem.session`: agent, session ID, folder), made when the agent names its session and moved along by every run that continues it: running, then done or failed with the start of its answer. `admin_work` list shows how to continue it, the briefing and the Inbox's Work tab show it, and the Lead's prompt says to continue a session for a follow-up instead of starting over. Code: the `workers.outsideRun` hook (`agents/use.ts`), set by the host and called from the delegate tool.

Tested: the delegate test with a fake `codex` checks the row (session, state, result, conversation).

Not built: a coding agent's session as a conversation of its own that the owner types into. It needs either a provider whose "model" is the CLI (each message sent with `--resume`, its output streamed as the answer), which needs the conversation's folder in the provider call, or a relay worker that pays a model call per message. The runs still show as the calling conversation's tool calls, with the command that opens the session in a terminal.

## 8. Improvement proposals

The improvement review is the memory review's twin for the agents' own instructions. The background model reads finished work with `athena.md`, `coordinator.md` and `worker.md` in full (as they are in the dev worktree) and proposes at most three small edits, each a passage copied from a file and its replacement, with the reason. Core keeps an edit only if its passage is in the file exactly once. Each is a proposal in the Inbox (kind `instructions`), shown as before and after; approving one applies it in Workstation's dev worktree, never in the folder Core runs from, and commits it there ("Proposal <id>: <reason>"), so the next merge carries it. A proposal to a file outside Workstation's repository is still applied in place.

When it runs is the Athena preference **Improvement proposals**: Off, After each piece of work (when a ledger row ends done or failed, over that row's conversations), Nightly (between 2 and 5 at night, once, over the day's conversations), or both (the default since 2026-12-21).

Since 2026-12-21 the review also reads her own `persona.md` and `operating.md` and, for a project's work, its `lead.md`. An edit to those is made at once, committed in her folder ("Learned: <reason>"), and waits in the Inbox marked as made: Keep closes it, Revert swaps the passage back and commits "Reverted: <reason>". An edit to Workstation's own profiles is code and still waits for Approve.

**Learning after each turn** (Athena preference "Learn after each turn", on by default): when Athena or a Lead finishes a turn, the background model reads that conversation since it was last read (an hour back at most) with the notes, as the memory review does. A note to add is kept at once (a Lead's only in its own project) and waits in the Inbox to keep or revert; a note to drop waits for Approve. Nothing runs without a background model chosen. Athena can run it at any time with `admin_review` (improvements). Code: `reviewImprovements` and `#proposalTarget` in the host, `commitInDev` in `conversation/dev.ts`, the prompt "review.improvements" in the prompt registry.

Tested: `dev.test.ts` runs the review against a scratch repository with the stub as background model, approves the proposal and checks the dev worktree's file and commit, and that the main folder is unchanged. Tested also: the coordinator's own file changed at once and reverted (`dev.test.ts`), and a note learned after her turn and reverted (`memory.test.ts`). Limit: the review sees the three profiles and her own files, not skills or topics, and it cannot propose code changes; a code change goes through a Lead and the dev worktree like any other work.

## 9. `ws`, Workstation in a terminal

`mise run ws` talks with Athena from a terminal; `mise run ws -- "where are we?"` sends one message, prints the answer and leaves; `--conversation <id>` (`-c`) opens another conversation. It finds the running Core through the discovery file, signs in with the owner token the way a browser does (a one-time link exchanged for a session cookie, signed out at the end), and reads the conversation's event stream: the answer streams as it is written, a tool call shows as a dim `▸ name` line, and a question becomes a prompt (yes or no, numbered options, or a written answer; an empty answer leaves it in the Inbox). Sending one message answers only what it raises: questions already waiting stay in the Inbox. Code: `apps/core/src/cli/client.ts` (the sign-in and event stream, shared with `scripts/merge-dev.ts`) and `apps/core/src/cli/ws.ts`.

Tried against a scratch Core with the stub model: a one-line answer, a long streamed answer printed whole, a confirm question answered from the prompt (the agent got "Yes"), a choice question left for later, and the interactive loop. Limit: it shows text answers, tool names and questions, not tool output, images or the work ledger; Ctrl-D in the interactive loop leaves without waiting for an answer still being written.

## External agents off

The owner keeps all work on Workstation's own agents for now (2026-12-21). One machine setting, **Use external agents** (`agents.external`, Preferences, Agents, above the delegation order), is off by default. While it is off, the delegation order as it applies has every coding agent switched off, whatever its own switches say: a call naming Claude Code, Codex or Antigravity is refused, the `agent` tool does not list them, the delegation rule says only "Hand every task to the built-in worker", and the Lead's coding-agent lines are left out. Turned on, the order's own switches decide, as before. The delegate code and section 7's session rows stay for when it is turned on. Code: `effectiveOrder` (`builtins/delegate/order.ts`), used by the host for the tool and for the prompts. Tested in `order.test.ts`; the delegate tests switch it on.

## Two trees: main and dev

The owner first removed the dev worktree and developed on a branch in the main checkout (2026-12-21), then the same day brought the two trees back with plain names: the main checkout (`~/Projects/workstation`, branch `main`) is what runs, and development happens in the dev worktree beside it (`~/Projects/workstation-dev`, branch `dev`, which `DEV_BRANCH` names). Commits on `dev` are made only with the owner's approval, so a merge carries only approved work. The code for both cases stays: `admin_dev` says when there is no dev worktree, preview runs from it when there is one, and Athena's instructions switch on the `workstation.dev` variable.

The merge flow is tooling for developing Workstation, not part of the product. What the product offers everyone is the safe move underneath it, in `apps/core/src/lifecycle/swap.ts`, which the merge script, Update now (see [Your folder and the machine folder](data-folder.md)) and `mise run restart` share. When to merge is the owner's own setup: a nightly timer and its report live in `setup/` in the owner's folder, not in this repository.

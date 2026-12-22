# Tools and configuration

> **Superseded in part (2026-12-20).** Files and shell are on by default in a project folder, the three delegation tools are one `agent` tool, and the instruction layers have a new order. See [Primitives](primitives.md).
>
> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

How Workstation offers tools to its agents, how the owner switches them on and off, and how agents installed on the machine (Codex, Claude Code, Gemini CLI, Antigravity) can later become tools. Built on 2026-12-11; the adapter part is a proposal.

## What was built

- **A tool catalog in Core** (`apps/core/src/tools/catalog.ts`). Tools come in groups. Each group is one Durable extension, installed once in the registry. A group says whether its tools need a folder.
- **Built-in groups.** "Files" holds Durable's own `read`, `write` and `edit`. "Commands" holds `bash`. "Test tools" holds the stub model's `stub_report` and `stub_fail`; it is off by default, and `$ui-showcase` switches it on for the conversation that calls it (see [UI conventions](ui-conventions.md)).
- **Switches at three levels.** A switch can be set for every conversation (the defaults), for a project, or for one conversation. The most specific one set wins. Setting a switch to `null` hands the decision back to the level below. A conversation's switches become its agent's `tools` list, which Core sets before each answer.
- **Folder tools start off.** Nothing asks before a tool runs yet (see [Asking a human with Durable](approvals-durable-mechanism.md)). `read` can also reach any file the owner can, vendor CLI login files included. So the owner switches them on where they want them. A folder tool is unavailable in a conversation outside every project.
- **The environment.** Tools run through Durable's `NodeExecutionEnv` in the conversation's folder, which is its project's first folder. Nothing sandboxes them yet (see [Sandboxing and permissions](sandboxing-and-permissions.md)).
- **The setup sidebar.** The right sidebar shows the open conversation's folder, how full its context is, its tool groups with switches, and the instructions Workstation gives it. For a new conversation not sent yet, it shows the tools the conversation will start with, and its switches change its project's, or the defaults outside projects.
- **The context meter.** "Used" is the token count of the conversation's last request, as the provider reported it. "Limit" is the model's context window from pi-ai.
- **The context breakdown.** Opening the meter shows the system prompt, the tools and the conversation. Durable reports no breakdown, only each answer's total usage. So Core estimates the system prompt and the tools at four characters a token. The system prompt is replayed from the conversation's stored system messages, and the tools are measured from the definitions it is offered. The conversation is what is left of the reported total. Before the first answer, everything is estimated.
- **Instructions in layers.** A conversation's instructions are joined from layers, broadest first. Workstation's own layer is fixed: where the conversation runs, its project and folders. Then come the owner's layers: for every conversation, then the coordinator's, or the project's, the section's and the conversation's own. The sidebar lists every layer the conversation has and marks the ones that are set. Each layer except Workstation's can be edited in place.

The endpoints are listed in [First slice](first-slice-protocol.md).

## Proposal: other agents as tools

The aim is for a Workstation agent to hand a task to an agent installed on the machine and get its result back, without Workstation touching that agent's login. The behaviour of each CLI is recorded in [Vendor CLI sub-agents](vendor-cli-subagents.md).

1. **An adapter per agent.** An adapter knows how to find the CLI on the `PATH`, report its version, and run one task in a folder through the agent's own non-interactive mode. Examples are `codex exec --json`, `claude -p --output-format stream-json` and `gemini -p`. It reads only the CLI's output stream, never its credential files. The CLI signs in through its own flow.
2. **Discovery, not configuration.** Core looks for known CLIs when it starts and when the owner asks. Each one found becomes a tool group with `kind: "agent"` and one tool, such as `delegate_codex`, with a `task` argument. Each is off by default, like the folder tools.
3. **A delegate tool parks.** The tool starts the CLI as a child process and streams its output into the tool call through `api.output()`. A long run parks, Durable's way, so a Core restart does not lose it. Cancelling the call stops the process.
4. **Limits come from Workstation.** The child runs in the conversation's folder with the approval mode that matches the owner's level for that conversation. Later it runs under nono. The adapter maps Workstation's levels to each CLI's own flags.
5. **The result.** The tool returns the agent's final answer and the files it changed, as a summary the calling model reads. The full stream stays in the tool's output.

The first step would be one adapter, Codex or Claude Code, with discovery and the parked tool, tested against a fake CLI script before any real one.

## Still open

- Approvals before a tool runs, and the owner's levels.
- Grouping and sharing tool sets between projects, beyond switches.
- MCP servers as tool groups.

## Tool descriptions

Preferences › Advanced lists every tool with the description the model gets. The owner can replace one for every conversation, never per project or conversation; Core stores it in the workspace and wraps the tool, so the next request uses it. Reset goes back to the tool's own. Code mode shows as one tool: its helper registrations follow its switch.

## Skills, the sidebar sections and the Advanced pages

Built on 2026-12-11 as steps 1 to 3 of [Advanced controls, skills and workflows](advanced-controls-skills-workflows.md).

- **Skills are found, not configured** (`apps/core/src/skills/`, our own code, no Pi dependency). Roots in precedence order, nearest first: the project's `.agents/skills` and `.claude/skills` from its first folder up to the repository's root, then `~/.workstation/skills`, `~/.agents/skills`, `~/.claude/skills` and `~/.pi/agent/skills`. A folder with `SKILL.md` is a skill and is not looked into further; up to two levels of grouping folders are searched. Links are followed, and the same real folder reached twice counts once (`alsoAt`). A later skill with a name already taken stays listed as shadowed. A file with no frontmatter, no description, an invalid name or over 256 KB is listed with its problem and never loaded. Only `name`, `description` and `disable-model-invocation` are read from the frontmatter. Only `SKILL.md` files are read, never anything else in the roots.
- **Other agents' folders** (`~/.codex/skills` without its `.system`, `~/.hermes/skills`, and Claude's synced skills in `~/.claude/skills/synced`) are counted but used only once the owner adds them on the Skills page. They join last.
- **Switches** work like tools: the defaults, a project and a conversation, `null` hands back to the level below. A found skill is on by default (Rajesh, 2026-12-11), except one with `disable-model-invocation`, which is never listed and works only through `/skill:name`.
- **The prompt.** The `skills` section lists each enabled skill as `- name: description (path)` while `load_skill` is switched on. It is kept to about 2% of the model's context window: descriptions are cut to 240, then 100 characters, then the furthest skills are left out, and the sidebar marks them. `load_skill(name)` (Skills group, on by default, no folder needed) returns `SKILL.md` and the list of the folder's other files. Scripts in a skill run only through `bash`, which stays off until switched on.
- **`/skill:name [text]`** in the message box: Core puts the skill's text before the owner's words in what the model gets, and the transcript keeps what the owner typed. An unknown name is refused with 404. The message box suggests the skills found.
- **Folder files.** `AGENTS.md`, or else `CLAUDE.md`, in the conversation's folder and each parent up to the repository's root, broadest first, become the `folder_files` section. They are read again for every request (cached for two seconds), so an edit applies to the next answer. The sidebar lists them as read-only layers under Instructions.
- **The context breakdown** now splits the system prompt into the skills list, the instruction layers, the folder files and the rest, all estimated at four characters a token.
- **The sidebar** folds into one-line sections with counts: Environment, Context (with "Summarize when full", the conversation's own `autoCompaction`), Tools, Skills, Instructions, and Hooks when a project has a check command. Each remembers whether it is open in this browser; Tools and Skills link to their Preferences page.
- **Preferences › Advanced** is a folding group: General (the existing settings), Tools and Skills. Tools lists every tool with its switch for new conversations, the description editor (moved here from General), its JSON schema, and where its code is (`@earendil-works/pi-durable@1.8.0` with its built file, or a Core file), readable but never editable. Skills lists every skill with scope, size, listing cost, problems and shadowing, its switch for new conversations or a chosen project, `SKILL.md` read-only, and the folders with Add for other agents' folders.

Checked with `skills/skills.test.ts` (frontmatter, fixture folders with a linked duplicate, shadowing, a malformed skill, an added vendor folder, the budget, folder files, and the whole path through Core with the stub model) and `tools/details.test.ts`, and by hand in a browser against a separate Core using this machine's real skill folders.

## Instructions, Context, Hooks and Code mode pages

Built on 2026-12-11 as steps 4, 5 and 7 of the plan's build order (workflows, step 6, not started).

- **Named texts** (`apps/core/src/prompts/registry.ts`). Every text Core itself sends a model has an id, a title, where it is used and its default: the skills list preface, summary instructions, the handoff after `/reset`, the subagent task preface, the failed-check follow-up, the reminder message, the review prompt and the title model's prompt. The owner's replacement is stored in the workspace with a hash of the default it replaced, so the page can say when Workstation's default changed since. `null` resets. Variables such as `{text}` are filled once; anything else stays as written.
- **Preferences › Advanced › Instructions** lists every place text reaches a model, in the order the model sees it: tool descriptions (on the Tools page), code mode's tool list (generated, read-only), the skills list, folder files (read-only, edit the files), Workstation's own layer (read-only), the owner's instructions for every conversation (edited here), then each conversation's own layers (edited in the sidebar, the coordinator's page and the project dialog). Below them, the texts sent at other moments, each editable with Reset and Workstation's default beside it.
- **Final prompt.** The sidebar's Instructions header opens the system prompt a conversation was last sent, section by section, and the tools offered with it, read from Durable's own context entries.
- **Compaction prompt.** Durable 1.8.0 takes instructions only for a manual `compact()`; `beforeCompact` can decline or supply a whole summary but cannot change the prompt. So the summary instructions apply to `/compact` without words of its own, and automatic summaries use Durable's built-in prompt. The summary model is Durable's (the conversation's model, or a harness `modelOverrides` entry); no setting for it was built.
- **Context** (Advanced › Context): automatic summaries on or off, the room kept for the answer (`reserveTokens`), the recent context kept word for word (`keepRecentTokens`) and how far ahead a background summary starts (`backgroundTokens`, Off is 0). They are `agent.*` preferences read through the harness's live `compaction` getter, so a change applies to the next request; a conversation's own "Summarize when full" still wins field by field. Tool output limits are per tool, not a harness setting (50 KB or 2,000 lines by default, `bash` keeps the end, code mode 4 MB); the Tools page changes them (below).
- **Hooks** (Advanced › Hooks): "Check after edits" (`hooks.checksAfterEdits`) switches the `afterRun` check hook for every project; the command stays per project. "Your tool descriptions" (`hooks.toolDescriptions`) switches the description wrapper. Fit images is listed without a switch: an image the provider rejects would fail every later request. No `beforeTool` or permission gate is offered.
- **Code mode** (Advanced › Code mode): the code mode tool's switch for new conversations (the same default as on the Tools page), the memory per script and the time per script (`codemode.memoryLimit`, `codemode.timeout`). The sandbox takes these when it is made, so they apply when Core starts. Saved scripts are not offered: Durable keeps only the values scripts `store()` and `load()` per conversation, not scripts.

Checked with `prompts/prompts.test.ts` (variables, the default-changed flag, an override reaching the model and the Final prompt, Reset, an unknown id refused) and a test in `tools/tools.test.ts` that the descriptions switch hands back the tools' own descriptions, and by hand in a browser against a separate Core.

## Durable options exposed on 2026-12-11

Part 3 of [Scopes and settings](scopes-and-settings.md). Each setting shows its scopes as badges.

- **Review before the answer stands** (Advanced › Hooks, `hooks.review`, off): Durable's `onYield` sends a final answer back once with the review prompt (editable under Instructions); the answer to the review stands, so it never loops. Each review is one more request. `afterTools`, `afterResponse` and `beforeRequest` are not offered: no safe built-in use was found.
- **A conversation's compaction thresholds**: the sidebar's Context section folds Room for the answer, Kept word for word and Summarize ahead under Thresholds, each over the machine's. Per-model overrides are not offered.
- **How each tool runs** (Tools page, per tool, for the machine): after a crash (`replay`), with other calls (`executionMode`), output kept in bytes and lines and which end (`outputLimits`), and offered always or only once `tool_search` finds it (`deferred`). Applied in the catalog's `wrapTool`, from the next call. Not per project or conversation: Durable keeps one registration per tool. `callers` is not offered.
- **Connection and reliability** (Advanced): retries, their first and longest delays, the stream's transport, timeout, provider retries and cache retention, how queued steering and follow-up messages are placed, what a failed run leaves queued (`afterFailedRun`), how many restarts a cut-off task gets (`restartLimit`) and how often live progress is stored. Each defaults to Durable's own and applies to the next request. Headers are not offered.
- **Client identity** (`identity.attribution`, on): off sends no Pi attribution headers. Read when Core starts.
- **Background agents** (`background_agent`, Subagents group, off): spawn, message (steer or follow-up), wait, stop, list. Each child is owned by a background anchor task, so the parent's Stop never reaches it; each message is a reporter task that posts the answer back as a follow-up unless a `wait` took it. The Agents panel lists them with Stop and opens their transcripts.
- **Repeating reminders**: `schedule_reminder` also takes `every_minutes` (at least 5) or `daily_at` (HH:MM on Core's clock). A repeat after a long stop skips the missed ones. The Agents panel lists each with its next time and Stop.
- **Images in a new conversation's first message**: the draft's message box takes images like any other.
- **Tool lines** show how long a call ran and Durable's remarks about it (a cut output, a crash) apart from the output.

Checked with tests in `tools/tools.test.ts` (review, tool rules and diagnostics), `conversation/controls.test.ts` (thresholds), `conversation/harness-settings.test.ts`, `conversation/images.test.ts`, `tools/reminders.test.ts` (repeating, restart, stop, next times) and `tools/subagent.test.ts` (background report, wait, stop).

## Questions (`ask_human`) and switched-off tools

Fixed on 2026-12-11 after a conversation asked the same yes-or-no question three times and never ran the command (the `bash` tool was switched off there, the model was a weak free one, and a 429 came in between).

- **The answer reads as an instruction.** A yes reads "The person answered: Yes. Go ahead now. Do not ask this again."; a no, "Do not do it, and do not ask this again."; other answers end "Continue with the task. Do not ask this again."
- **No second ask.** When the model asks a question identical (kind, title, message, options) to one answered since the person's last message, the call returns the earlier answer at once ("You already asked this, and the answer stands.") and the person is not asked. After a new message from the person, or for a reworded question, it asks again.
- **The description** says what the tool does, not when to use it (changed on 2026-12-20, after Athena answered "Hello" with a question card): it pauses work already started until the person answers, and the reply itself is how an agent talks to the person. The shared habits say the same in one line. There is no list of cases.
- **No modes.** Plan, Ask to edit and Execute were removed on 2026-12-20, with the mode button, its Shift+Tab key and a project's default mode. Every conversation works as Execute did. An owner who wants a plan first, or to approve each edit, says so in the message or the instructions. A `mode` left in stored projects and conversations is dropped when they are read. Athena's Admin mode is a separate thing and stays.
- **The card** has Answer and Decline. A message typed in the message box while a question waits sets the question aside (`discuss`): the agent's turn ends and it reads the message next.
- **Parking.** The clock on the card sets `parked` on the conversation (`PATCH /api/conversations/:id`). The agent keeps waiting, the card folds to one line, and the conversation leaves "needs you" for a quiet "parked" count in the status bar. It comes back when the conversation is opened again, and the mark is dropped when the question is answered or the run ends.
- **Switched-off tools.** The `tools_off` section lists every tool switched off in the conversation and tells the model to say which it needs instead of pretending to run it.
- A retry after a failed request replays the stored transcript, answered question included; it never reopens the question.

Checked with `tools/ask.test.ts` (the yes text, an identical repeat answered without asking, a new message or a different question asking again, a 429 retried after the answer) and the system prompt check in `tools/tools.test.ts`.

## Other agents as tools: first build

> **Removed on 2026-12-22**, see [Vendor CLI sub-agents](vendor-cli-subagents.md).

Built on 2026-12-11 from the proposal above, without parking or approvals.

- **`delegate`** (group "Other agents", `kind: "agent"`, off by default, needs a folder) takes `agent` (`antigravity`, `codex` or `claude-code`), `task`, `mode` (`read-only` by default, or `edit`) and `session` to continue an earlier run. Code in `apps/core/src/delegate/`; events in `packages/protocol/src/delegate.ts`.
- **One adapter per agent** (`delegate/adapters/`): its programs, its arguments in its own print mode, and a parser into Workstation's events (session, text, tool, result, error). Agents without an adapter are listed in `delegate/adapter.ts`.
- **Discovery** looks on the PATH and in `~/.local/bin`, `~/.npm-global/bin`, mise shims, `~/.bun/bin`, `~/.cargo/bin`, `/usr/local/bin` and `/usr/bin`, and asks `--version`. It never reads login files. The child gets Core's environment without `CLAUDE*` and `ANTHROPIC*` variables.
- **Running and stopping.** The agent starts in its own process group with stdin closed; its events stream into the call's output. Stop on the call sends SIGTERM to the group, then SIGKILL after 3 seconds, and the group is killed when the agent exits, so a command it left in the background dies with it. The final event, not the exit code, decides success.
- **Modes.** Antigravity: `--sandbox` and `allowNonWorkspaceAccess: false` always; read-only is its default `request-review` mode (not `--mode plan`, which writes a plan and asks for approval), edit adds `--mode accept-edits`. Codex: `--sandbox read-only` or `workspace-write`, and `codex exec` rejects approval requests. Claude Code: `--permission-mode default` (reads allowed, the rest denied) or `acceptEdits`; the owner's own allow rules in Claude Code still apply.
- **The Agents panel** lists the agents found and the conversation's runs with Stop (`GET /api/conversations/:id/delegates`). Runs are kept in memory until Core restarts.
- **Opening a run's session in a terminal** (asked by Rajesh, 2026-12-11). Each run carries `terminalCommand`, `cd <folder> && <agent> <resume>`: `agy --conversation <id>`, `codex resume <id>`, `claude --resume <id>`. The program is its bare name when the PATH finds the same file, else its whole path. When Core has `CODEX_HOME` or `CLAUDE_CONFIG_DIR`, or the program is Omarchy's account dispatcher and its account home is not the default, the command and the run both pin that account, because a session is found again only under its own account. The command ends the tool's result, so the model can pass it on; the tool call in the chat and the Agents panel show it with Copy, and Open in terminal when `xdg-terminal-exec` and a display exist (`POST /api/delegates/:id/terminal`, which runs only the command Core built for that run).
- **Resume, not attach.** Tested on 2026-12-11 with agy 1.5.28, codex-cli 0.177.0 and Claude Code 2.1.345, each command run as copied from another folder in a login shell: all three open a finished print-mode session in their interactive interface with its history. While the print-mode run is still going, Codex says the conversation is open in another app and offers to take it over; Claude Code shows the session as far as it was written when opened, without following it, and a message sent there would write to the same session; Antigravity shows nothing of it yet. So Open in terminal waits for the run to end, and the Copy tooltip says so. The interactive session runs with the owner's own settings in that agent (Antigravity's and Claude Code's auto modes here), not the run's read-only flags. A folder the agent has not been trusted in first asks to trust it.
- **Not built:** parking across a Core restart (a run in flight when Core stops is killed, and the call is not rerun), forwarding approvals to the owner (the two-way modes in [Vendor CLI sub-agents](vendor-cli-subagents.md)), and sandboxing beyond each agent's own flags.

Checked with `delegate/delegate.test.ts` (each parser on recorded lines; through Core with a fake `codex`: off by default, the answer back, the run listed, Stop killing a background command) and by hand with a one-word read task against agy 1.5.28, codex-cli 0.177.0 and Claude Code 2.1.345.

## Project settings

Since 2026-12-11 a project can set its own model and thinking level for new conversations, summarizing and compaction thresholds, and the review hook, besides its tools, skills, instructions and check command. The page is described in [Scopes and settings](scopes-and-settings.md); Core resolves conversation, then project, then machine, field by field, tested in `conversation/project-settings.test.ts` and `tools/tools.test.ts`.

## Skill folders and the skill viewer (2026-12-11)

The Skills page lists every folder Core looks in as a row with a switch: a project, own or added folder is hidden while off (still listed, counted, not scanned), and another agent's folder is used only while on. The folder-plus icon adds any existing folder by its full path, through the folder picker, as an "Added" (`custom`) root; added folders can be removed. Core keeps `hiddenSkillRoots` and `customSkillRoots` in the workspace state. A skill's row opens a read-only split viewer: its files as a tree, and the chosen file rendered (Markdown, highlighted code, images; binary or large files are named only), with `SKILL.md`'s full description as a header. Two icons show the folder, or the chosen file, in the computer's file manager through `POST /api/skills/open`, which accepts only skills a scan found and files that stay inside the skill's folder. Tested in `skills/skills.test.ts`.

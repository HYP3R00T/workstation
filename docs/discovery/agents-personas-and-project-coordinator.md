# Agents, personas and the project coordinator

> **Superseded in part (2026-12-20).** Athena, the coordinator and the worker are profile files, and `subagent`, `background_agent` and `delegate` are one `agent` tool. See [Primitives](primitives.md).
>
> **Update 2026-12-12 (built):** parts of sections 4.1 and 4.2 are replaced by [Agents: one registry in `.agents`, and Be versus Ask](agents-registry-and-modes.md): one word (agent, no separate persona kind), agents stored in the shared `.agents/agents` folder, and `#name` meaning Be.

A plan, not a build. Asked by Rajesh on 2026-12-12: a place that lists the sub-agents we have so skills can use them, as egm.dev ships skills together with the agents they need; personas for agents (Athena, a project coordinator); a project coordinator that opens as the project's default conversation and only delegates; and an order of preference for where delegated work goes. Researched on the same day from egm.dev and its plugin files on this machine, Claude Code's docs (sub-agents, skills, agents overview, Projects) and the repo. Nothing was built or committed. **Recommended** marks the option this document suggests; section 7 lists what Rajesh still decides.

## 1. Where we stand

- `subagent` (`apps/core/src/tools/subagent.ts`) hands a task to an anonymous child conversation: same tools, no definition, no name. The Agents panel lists the children of one conversation, not definitions.
- `delegate` (`apps/core/src/delegate/`) hands a task to Antigravity, Codex or Claude Code installed on the machine. Its agent list is the three adapters, fixed in code.
- One global coordinator exists (`CoordinatorProfile`: name, avatar, colour, tone, instructions) with its own window, so Athena is already a profile, not a concept.
- Projects have instructions, folders and conversations, but no coordinator conversation. The skills scanner finds skills in `.agents`, `.claude`, `.pi` roots; nothing scans for agents.

## 2. What egm.dev does

egm.dev is Google's Elephant-Goldfish Model, a plugin of 8 skills and 10 agents. It is installed here (`~/.claude/plugins/marketplaces/egm`).

- **Agents are persona files.** `agents/<file>.md`, frontmatter `name` (`egm-style`), `description`, `license`; the body is a fixed core mandate (read-only, stateless, no chitchat), a role ("You are Style Goldfish"), and instructions that branch on a `Mode` the caller passes (BRAINSTORM or REVIEW). They carry no tool list or model: the harness decides.
- **Skills name the agents they need**, in prose and tables, by registered name (`egm-zoom-out`) and by file (`agents/zoom_out.md`). A review skill runs stages, each stage naming which agents run in parallel, which document standard each gets, and where each report is written.
- **One portable rule for spawning**: use the harness's subagent tool (Antigravity `invoke_subagent`, Claude Code `Agent`, Codex `spawn_agent`); where it registers named agents, request the name; otherwise spawn a general agent and tell it to read the persona file first. If nesting is unsupported, the skill dispatches the reviewers directly instead of through the `egm-synthesizer` agent, which itself spawns reviewers. With no subagent tool at all the skill stops, because a review in the same context is not a fresh-eyes review.
- **Lesson for us**: a skill plus its agents is one shippable bundle, and agents must be addressable by a stable name, spawnable with a prompt, and have a fallback for harnesses without them.

## 3. What Claude Code does

**Subagent definition.** A Markdown file with YAML frontmatter; the body is the system prompt. `name` and `description` are required. Optional: `tools` and `disallowedTools`, `model` (alias, full ID or `inherit`), `permissionMode`, `maxTurns`, `skills` (preloaded whole), `mcpServers`, `hooks`, `memory`, `effort`, `isolation: worktree`, `background`, `color`. Unknown fields are ignored. The description is what the parent model reads to decide when to delegate, so descriptions are kept short (warning above 15,000 tokens in total).

**Scopes**, highest first: managed, session flag, project `.claude/agents/`, user `~/.claude/agents/`, plugin `agents/` (plugin names are prefixed `plugin:name`). Same name: the higher one wins. Files are watched and picked up within seconds.

**Skills use agents** through two frontmatter fields: `context: fork` runs the skill's body as the task of a subagent, and `agent: <type>` picks which one (`Explore` in the docs' example). The other direction, a subagent preloading skills, is the agent's `skills` list. Subagents cannot ask the person questions and cannot spawn deeper than a depth limit.

**Coordinating agents.** A main-thread agent can restrict which subagents it may start with `tools: Agent(worker, researcher), Read`. The overview page names five ways to work in parallel; the ones that fit us are subagents (summary returned to the parent), agent teams (a lead, shared task list, messaging; experimental) and Projects.

**Projects (the model Rajesh points at).** One long-running conversation where Claude acts as the Project coordinator; it takes what you send, decides what becomes a thread or goes to a thread already working in that area, answers quick questions in place, and "sees what threads report back, not every step they take". Threads are separate sessions that each do one piece and report back. Project instructions reach every new thread and the coordinator (16,000 characters). The coordinator runs at lower effort than threads, set in the project's settings. An Overview pane shows what finished and what waits for the person. Third-party tools are reached only as MCP servers; there is no vendor-agent failover.

## 4. Proposed design

### 4.1 One registry, two kinds of entry

**Agent** = a role: what it does and with what. **Persona** = who it is and how it talks. Keeping them apart lets Athena's voice sit on the global coordinator and also on a project coordinator, and lets a reviewer agent stay anonymous.

| Kind    | Fields                                                                                                                                                                                                  |
| ------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Agent   | `name`, `description`, body (instructions), `tools` (group or tool names), `model`, `skills`, `maxTurns`, `persona` (optional), `backends` (optional order, section 4.4), `role: worker \| coordinator` |
| Persona | `name`, avatar, colour, tone, voice instructions; today's `CoordinatorProfile`, generalised                                                                                                             |

An agent file is valid Claude Code frontmatter plus a few extra keys that Claude ignores, so the same file works in both worlds. Imported agents (egm's, Claude's) keep their own scope and are read-only here.

### 4.2 Where they live and how they are found

Files, like skills, not Durable documents: they are text people version, share and copy, and egm and Claude Code already ship them that way. Roots, nearest first, mirroring the skills scanner: project `.workstation/agents`, `.claude/agents`, `.agents/agents`; machine `~/.workstation/agents`, `~/.claude/agents`; and plugin `agents/` folders of plugins found on disk (egm). Workstation writes only its own roots. Personas live in `~/.workstation/personas/`. Same name: nearest wins, shown in the list as shadowed.

Core exposes `GET /api/agents` (found definitions with scope, path, size, status, backend availability) and read/write for Workstation-owned files, and watches the roots.

### 4.3 How skills and tools use agents

- `subagent` gains an optional `agent` argument naming a definition; Core starts the child with that agent's instructions, persona, tool group, model and skills. No `agent` keeps today's anonymous child.
- A skill's frontmatter honours Claude Code's `context: fork` and `agent: <name>`; `run-skill` starts the named agent with the skill body as its task. Skills that name agents in prose (egm) work because the model sees the registry's names and descriptions in its prompt under a size budget, like the skills list.
- The model's agent list follows the skills list rules: one line per agent, switchable per project and conversation, and a skill can state "needs agents: a, b"; the Skills page shows a skill whose agents are missing as unusable rather than failing mid-run.

### 4.4 Delegation order

> **Removed on 2026-12-22.** At Rajesh's word Workstation no longer hands work to coding agents installed on the machine (Claude Code, Codex, Antigravity): the adapters, the delegation order, the `agents.external` setting and `runs_on` profiles are gone, and the `agent` tool starts only Workstation's own agents. The setting had been off by default and unused. What this note says of them stays as a record; the last version with the code is `46da93d`.

An ordered list of backends: `workstation` (a built-in agent on a Pi model), `claude-code`, `codex`, `antigravity`. Set once for the machine, overridden per project, and per agent definition (`backends:`). Moving rows reorders it, with a switch per row. The coordinator and `subagent` take the first backend that is installed, enabled and not marked exhausted. A backend is marked exhausted for a while when its run fails with a clear quota, rate-limit or sign-in error, and the next one gets the same task with a note saying where the first stopped. Limits to state in the UI: third-party backends get the task text and the agent's instructions flattened into one prompt, not Workstation's tools, skills or persona; a task with side effects (edit mode) that failed halfway is rerun elsewhere only when the coordinator or person says so.

### 4.5 The project coordinator

- **One coordinator conversation per project**, created the first time it is needed, opened by clicking the project's name. The chevron alone expands and collapses its conversation list. The coordinator is the first row of that list with its persona's avatar; the New conversation button still makes ordinary conversations, which are never blocked by it.
- **It only delegates, by construction, not by prompt.** Its tool set is `subagent` (with `agent`), `delegate`, list and read its workers' state and answers, send a worker a follow-up, stop a worker, `ask_human`, and read-only project facts. No file, shell or web tools, so it cannot do the work itself. Its instructions (the project's, plus a fixed coordinator layer) tell it to start a worker for each task, pass new work to a running worker in the same area, answer quick questions in place, and merge worker results back to you.
- **Non-blocking.** Workers run as background children (Durable's background-owner pattern, `22-subagent-background.ts`), report back as follow-ups, and you can keep sending the coordinator work while they run. The coordinator reacts when a result lands. A task Rajesh stops stops its worker.
- **Cheap by default.** Its model and thinking level are separate settings, low by default, as in Claude Projects; workers use the agent's own model.
- **Visibility.** Workers appear under the coordinator in the Agents tab (running, done, needs you), the project row shows a dot when one waits, and the transcript of any worker opens read-only.
- **Global handoff.** Athena sends project requests through `admin_delegate`. Core opens or reuses the project's coordinator, including when the request references a conversation in that project. The project coordinator decides how to handle the work. Athena can start a standalone conversation for work outside projects.
- **Return path.** The project coordinator publishes a short finished or blocked report with `admin_update_project`. Core records the update in Athena's transcript without starting a new model turn and deduplicates each outcome by handoff ID. Live project questions appear above Athena's composer and the answer settles the original project tool call.

### 4.6 Where it appears in the UI

Icon-first, per [UI conventions](ui-conventions.md). A new **Agents** page in Preferences with two tabs, Agents and Personas, using the Skills page's list, search, scope chips and detail layout; one icon for the area everywhere (`Bot` is taken by the panel's Agents tab, so the registry uses `Users`; to confirm). Rows: name, persona avatar, scope chip, backend chips in order, model. The editor edits Workstation-owned files in place; others show a Copy to Workstation button. Delegation order sits at the top of the same page as a reorderable list (grip, switch, status dot). The conversation's right sidebar gets an Agents section next to Skills, with a per-conversation switch. A project's settings gets its own delegation order and coordinator model.

### 4.7 Delegated conversations (decided and built)

**Decisions (Rajesh).** Workers are listed nested under the coordinator that started them. Finished workers stay until the coordinator is cleared; clearing takes them out of the lists (their transcripts remain in the store).

**Today.** `subagent` and `background_agent` make a Durable child conversation owned by the call. It is not filed in the workspace, so it is in no sidebar list; it is reachable only read-only through the Agents panel. `delegate` runs a real Codex, Claude Code or Antigravity process once in the project folder. That agent keeps its own session; Workstation keeps the output in the transcript, a run record and an open-in-terminal command. A project coordinator uses these same tools, so none of its work is visible as a conversation.

**Rules that hold either way.**

- A coordinator (global or project) is not edited and not forked. Core refuses both with 409 and the page shows no pencil or fork icon there. What it offers is clearing and delegating.
- A coordinator never does the work. A delegation always becomes a _worker conversation_, which may do the work with its own tools or hand it on to a coding agent.

**What a worker conversation is.** An ordinary conversation that records who started it (`workerOf`, the coordinator's id) and what it was asked. Its first message is the task. It has its own model, tools, transcript and Tools sidebar like any conversation. It differs in three ways:

- **Status:** running (spinner), done (check) or failed (alert), kept on the conversation so the sidebar and the coordinator can show it without opening it.
- **Report:** when it finishes, its final answer is posted back to the coordinator as a follow-up message, as background reporters do today. The coordinator merges and reacts. The coordinator can read a running worker's progress and send it more work.
- **Control:** the person can open it, send it a message to steer it, or stop it. Stopping one never stops the coordinator or its other workers.

**A third-party agent inside a worker.** The worker calls `delegate`. The existing delegate card shows who took it, the live steps, the result and the open-in-terminal command. The worker is the visible conversation, and the coding agent's session stays in that agent's own store.

**Sidebar.** A project's workers sit under its ordinary conversations in a "Delegated" group, newest first: the latest four, then "N more". The global coordinator's workers sit under the "Conversations" heading the same way. A spinner shows while a worker answers and a check when it has. Workers are never in the ordinary lists or counts.

**Built.** `subagent` and `background_agent` calls made by a coordinator file the child as a conversation with `workerOf` set, in the coordinator's section (none for the global one). It keeps the coordinator's model, and has the tools the coordinator has switched on for workers, minus admin, subagent, background agent and ask. Anything else's children stay internal as before. Not built: a failed status (a worker shows working or done), and a report of the worker's answer beyond what the tools already return.

### 4.8 Admin tools and nested scopes

A coordinator can change the _running_ Workstation (conversations, sections, projects), never its source code. Source changes stay an ordinary project task.

**Scopes nest like dolls.** The same five tools, `admin_list`, `admin_rename`, `admin_delete`, `admin_create` and `admin_update_project`, exist at two levels, and the level is decided by Core from who is calling, never by what the model is told:

| Caller                                  | Default                                          | Scope           | May do                                                                                                                                     |
| --------------------------------------- | ------------------------------------------------ | --------------- | ------------------------------------------------------------------------------------------------------------------------------------------ |
| Global coordinator (Athena)             | on                                               | everything      | list, rename and delete conversations, sections and projects; create projects and sections; change a project's instructions and folders    |
| Project coordinator                     | on                                               | its own project | the same on its conversations and sections, rename its project, change its instructions; not delete or create projects, not change folders |
| Ordinary conversation in a project      | **off**, switched on for that conversation alone | that project    | as a project coordinator; it cannot change itself or any coordinator                                                                       |
| Ordinary conversation outside a project | off, and cannot be used                          | none            | the setup panel says "Needs a project"                                                                                                     |
| Worker                                  | never                                            | none            | "Not for workers"                                                                                                                          |

**Where they are switched.** Not in the machine's Preferences › Tools nor on a project's tools list: they are not generic tools. Athena's switches are in Preferences › Agents › Athena (its name), under Tools. A project coordinator's are in the project's settings, in a separate Coordinator section. Any other conversation switches them on in its own sidebar Tools list. A machine or project switch never turns them on for an ordinary conversation.

**Enforcement.** Core works out the switches for each conversation (`#adminSwitches`) and the scope for each call (`scopeOf`). Each call checks every target in Core: a caller that names another project's conversation, section or project is refused with a message, whatever its prompt says. No caller can rename or delete a coordinator, or itself. Workers and subagents have the tools removed from the copy they inherit.

**Deleting.** The coordinator is told to delete only what the owner named in their message and to say exactly what went: a project delete reports its sections, conversations and that its folders were left alone. Following the owner's rule that they are not asked to confirm what they already requested, there is no confirmation prompt; the coordinator asks with `ask_human` only when the request could mean several things. Core's own limits stay: a project keeps one section, and deleted transcripts remain in the database file.

**In the UI.** Each admin call shows as a card in the conversation: an icon for the action, the target, and Core's result, in red for a refusal.

## 5. Build order

1. Registry: scanner, `/api/agents`, Agents page (read, search, copy-to-own, edit own), Athena and a seed set of built-in agents (researcher, reviewer, implementer, explorer). Tests on the scanner like `skills.test.ts`.
2. Use: `subagent({agent})`, `context: fork` and `agent:` for skills, the agents list in the prompt, skills-needs-agents check, EGM agents visible.
3. Personas: generalise the coordinator profile, Personas tab, persona on an agent.
4. Project coordinator: lazy conversation, sidebar click and chevron behaviour, restricted tool set, background workers with follow-ups, coordinator settings.
5. Delegation order: backend list and exhaustion detection (reusing the delegate adapters' error events), `backends:` per agent, per-project override.

Every step ends with tests, a Core run and screenshots of the UI in both themes.

## 6. What does not carry over from Claude Code

Claude's Projects run threads in the cloud with a shared environment; ours run on this machine under Core, so there is no cloud tier and no Overview pane beyond the Agents tab. Plugin-agent restrictions (no hooks, MCP servers or permission mode for plugin agents) apply to imported agents only. `isolation: worktree` and `memory` are stored if present but not acted on in the first slices.

## 7. Open decisions for Rajesh

Asked one at a time, in this order:

1. Whether agents are files (Claude-compatible, shareable, importing egm's and Claude's) or records inside Workstation. **Recommended: files.**
2. Whether personas are their own entity or fields on the agent. **Recommended: own entity.**
3. What the project coordinator may use: delegation tools only, or also read-only project tools. **Recommended: delegation plus read-only project facts, no file or shell tools.**
4. Whether failover to the next backend is automatic on a clear quota or sign-in error, or always asks. **Recommended: automatic, and tell the coordinator in the result.**
5. What the first built-in agents are and whether egm's are seeded as examples.

## Sources

- egm.dev and `~/.claude/plugins/marketplaces/egm` (`agents/`, `skills/egm-review/SKILL.md`, `resources/execution_instructions.md`), read 2026-12-12.
- Claude Code docs: [Create custom subagents](https://code.claude.com/docs/en/sub-agents), [Extend Claude with skills](https://code.claude.com/docs/en/skills), [Run agents in parallel](https://code.claude.com/docs/en/agents), [Projects](https://code.claude.com/docs/en/claude-projects).
- Repo: `apps/core/src/tools/subagent.ts`, `apps/core/src/delegate/`, `apps/core/src/conversation/workspace.ts`, `packages/protocol/src/{agents,delegate,index}.ts`, [Tools and configuration](tools-and-configuration.md), [Advanced controls, skills and workflows](advanced-controls-skills-workflows.md), [Projects, sections and the coordinator](projects-sections-and-coordinator.md).

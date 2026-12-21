# Primitives

What every agent in Workstation is made of, and how Athena, a project's coordinator and a worker are built from the same parts instead of code paths of their own. Decided with Rajesh and built on 2026-12-20. It replaces the parts of [Tools and configuration](tools-and-configuration.md), [Agents, personas and the project coordinator](agents-personas-and-project-coordinator.md) and [Memory approach](memory-approach.md) that describe three delegation tools, the coordinators' fixed tool lists and notes kept only in Core's store.

## The five parts

- **Instructions.** Text in layers, general before specific. Every conversation gets the same order (below).
- **Skill.** A folder with a `SKILL.md` that the agent reads when a task needs it. The prompt carries one line per skill.
- **Tool.** Something the agent can call. Tools come in groups and are switched at three levels (defaults, project, conversation).
- **Profile.** A Markdown file with frontmatter, in the Claude Code agent format: who the agent is and which tools it may have. Athena, the coordinator and the worker are profiles in `apps/core/src/profiles/`. The owner's agents in `~/.agents/agents` and `~/.claude/agents` are the same kind of file.
- **Conversation.** Where an agent runs. A conversation can start children, which report back to it.

MCP is a source of tools and code mode is a way of calling them; neither is a part of its own. MCP stays out of `dev` for now (see the MCP decision of 2026-12-13).

## How an agent reaches the world

Use the first of these that works, so that new tools are rare:

1. A command line program through `bash`. Secrets the owner stored are already in the shell's environment by name.
2. A skill with a script, for a service that has an API and no program.
3. An MCP connector, when one exists and the first two do not fit. Not built now.
4. A tool written in Core, only when it needs Core's own state: asking the owner, starting an agent, schedules, the admin tools.

`read`, `write`, `edit` and `bash` are on by default wherever a conversation has a project folder. A switch at any level turns them off. Nothing asks before a tool runs: a tool that is on is allowed, and the agent asks with `ask_human` where a decision is the owner's.

## Prompt order

Durable builds the system prompt from sections that extensions add, and always puts the conversation's `instructions` last. So the order is fixed in two halves.

Sections, in this order: the folder's files (`AGENTS.md`, `CLAUDE.md`), the skills list, the agents list, the note on tools that are switched off.

Then the instructions, composed by `instructionLayers` in `apps/core/src/conversation/workspace.ts`:

1. **Base.** Workstation's own text, the same for everyone: what it is, how to work, how to read a message's envelope.
2. **Owner.** Personalization, then the owner's instructions for every conversation.
3. **Profile.** The profile's body with its variables filled in; then the role a named agent plays, for a worker started with one; then, for Athena, the owner's own instructions for her.
4. **Place.** The project and section, its folders, where working files go, saved commands, a worker's checkout; then the project's, the section's and the conversation's own instructions.
5. **State.** What changes while the conversation runs: the project's status note, its notes, a side chat's rule, the mode's rule.

Durable stores each section and sends again only the ones that changed, so the order matters for reading (later wins) more than for cost.

The coordinator's page and each project's settings page show this whole prompt live, on the right half (2026-12-21): `POST /api/prompt-preview` with a target (`coordinator` or `{ lead: projectId }`) and the page's unsaved edits runs the same `instructionLayers`, tool switches, skills list, agents list and switched-off note a turn uses, and returns each part in order with its source (a file to open, a page, `code` or `live`), its tokens, every tool with the switch that decided it, and how an owner's message arrives in its envelope. The conversation's System prompt dialog uses the same labels (`promptLabel` in the protocol). Pi's own base text is not shown: Durable adds it and Core cannot read it before a turn.

Two trims keep the fixed part small. The skills list is grouped under each skills folder, with one line per skill (`- name: description`, cut to 200 characters); when it is over its budget the descriptions are cut to 100, then the last skills are dropped and the list says how many. The note on switched-off tools has one line per group, and leaves out groups only coordinators get. No profile locks a tool out (2026-12-20): a profile's `on` and `off` are defaults, and every agent can be given any tool.

## Profile files

Frontmatter, beyond `name` and `description`:

| Field             | Meaning                                                                                                                            |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------------- |
| `on`              | Tools that start on for it. The conversation's own switch still wins.                                                              |
| `off`             | Tools that start off for it, such as Athena's file and shell tools. A default, never a lock: the conversation's switch wins.       |
| `disallowedTools` | Read as `off` in a profile (changed 2026-12-20: no tool is locked out of Athena or a worker).                                      |
| `agents`          | Which agents its prompt lists: `none`, `all`, or names. Any conversation can still start an agent by a name it is given.           |
| `workers`         | The profile its children get. Its children start from a copy of its own tool switches.                                             |
| `runs_on`         | A coding agent installed on the machine (`claude-code`, `codex`, `antigravity`) that does the work, with the body before the task. |

The body takes `{variables}` (`{name}`, `{project.name}`, `{delegation.order}`, `{rules.delete}`) and lines that start with `{if project.review}` or `{if project.isolation}`, which are kept only when that is on.

Which profile a conversation has is decided by `profileOf`: a child of a conversation is a worker, the global coordinator is Athena, a project's coordinator is the coordinator, and any other conversation has none. Athena's name, look and the owner's instructions for her stay in Core's store and feed her profile.

## One list, and a starting point at each level

Workstation's own profiles are read by the same scanner as the owner's agents, as the last folder in the search (scope `builtin`). Preferences, Agents shows them first, read-only. Copying one writes a file to `~/.agents/agents`; a file there with a built-in profile's name (`athena`, `coordinator`, `worker`, or a coding agent's) replaces that profile, and the built-in one shows as replaced. Only the owner's own folder can replace a profile: a project's or a plugin's file with the same name cannot.

The owner's agents honour the same tool fields as the built-in ones. A conversation that becomes an agent with `#name` keeps only the tools the file lists, never has the ones under `disallowedTools`, and has the ones under `on` wherever they can run. Its `agents` line decides which agents its prompt lists. `workers` is read only for a file that replaces Athena or the coordinator.

A profile is where a conversation starts, and each level after it only overrides:

- **Machine.** Preferences, Agents: "New conversations start as" names an agent, or none.
- **Project.** The project's settings: "Start as" follows the machine or names its own (or none).
- **Conversation.** It starts as that agent; `#name` between messages changes it and `#` alone drops it. Tool, skill and agent switches set after that are the conversation's own, shown with their level, and clearing one goes back to the level below.
- **Message.** `#name` for an agent that runs as a child, `$skill`, and the model picker apply to the next message. Nothing changes inside a message.

Athena's page keeps her name, face and the owner's instructions for her, which fill in her profile; it links to the profile on the Agents page. The Instructions page lists the prompt in the order above.

## One agent tool

`agent` replaces `subagent`, `background_agent` and `delegate` (`apps/core/src/tools/agent.ts`).

- `action: start` (the default) with a `task`: a fresh child with the caller's tools.
- `agent`: a name from the agents folders, which the child then plays; or a coding agent on the machine, or `auto` for the owner's order of them.
- `background: true`: the caller goes on, and the answer comes back as a message.
- `action: message`, `wait`, `stop`, `list`: for background agents.

Switches stored under the old names carry over when the workspace is read: `agent` is on where any of the three was on. Agent files that name the old tools still work. The web app draws a card for `agent` calls and for the old names in earlier conversations.

## The coordinator's notes

A project's notes are the file `notes.md` in its folder under the Workstation folder (`~/Workstation/projects/<name>/notes.md`), one bullet per note. The file is the truth. Core reads it before a conversation in the project answers and keeps a copy in the workspace, which gives each note an ID and shows it in the app. A note whose text is unchanged keeps its ID.

The coordinator has no file tools, so it writes the file only through `admin_remember` and `admin_forget`. The owner edits it in the app or in any editor. Every conversation in the project reads the notes. Notes kept before this change are written to the file the first time it is needed. A renamed project gets a new file from Core's copy; the old one is left where it was.

## Kept as they are

- The `admin_*` tools, 19 since `admin_work`, `admin_search`, `admin_review`, `admin_dev` and `admin_merge` (2026-12-21). One code-mode interface would be smaller, but only pays off if Athena does bulk work.
- Code mode stays a switch of its own, and tool search stays out of the switched-off note.
- Personalization and the instructions for every conversation stay two stores, read one after the other.
- A project coordinator's persona is still chosen when the coordinator is first opened, and cannot be changed afterwards from the settings.
- `voiceText` (a coordinator that speaks as a named agent) and `agentIntro` (a role a child plays) stay two functions: they say different things.

## Smaller merges

- Tools, skills and agents read their three levels of switches through one function, `switchAt` in `apps/core/src/tools/switches.ts`.
- The built-ins' unused `audience` field is gone; a group's `scope` already says who gets it.

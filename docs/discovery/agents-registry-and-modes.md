# Agents: one registry in `.agents`, and Be versus Ask

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

A decision record, built on 2026-12-12 and not committed. Discussed with Rajesh on 2026-12-12. It narrows and in places replaces sections 4.1 and 4.2 of [Agents, personas and the project coordinator](agents-personas-and-project-coordinator.md): the word is **agent** everywhere, there is no separate persona kind, and agents live in the shared `.agents` folder. Section 8 says what was built and where it differs from the plan. Sources are listed at the end.

## 1. Decisions

- **One word: agent.** A persona is not a second kind of thing. Voice, tone, avatar and colour become optional frontmatter fields of an agent file.
- **The shared folder, not ours.** Agents are files in `.agents/agents/`, next to `.agents/skills/`: in a project's folder (and its parents up to the repository root) and in `~/.agents/agents/`. This is the folder most open-source agents already read, so one agent file serves several tools. Workstation reads and writes there; it does not keep agents in `~/.workstation`.
- **Extra read-only sources are optional.** `.claude/agents` and the `agents` folders of Claude plugins can still be scanned, each switchable off in Advanced. Nearest definition wins; a later one with the same name is listed as shadowed, as skills are.
- **Three levels of on/off**, the same as skills: defaults, project, conversation. A found, valid agent is on unless a level switches it off.
- **Be and Ask are decided by who triggers.**
    - You type `#name`: this conversation becomes that agent (Be).
    - A skill or the model delegates: a child conversation does the work and reports back (Ask), through the `subagent` tool with an agent name.
    - An agent file may set `mode: ask` for reviewer-type agents that should always run fresh.
    - There is no second trigger for the user to delegate. "Have the reviewer look at this" makes the model call `subagent`.
- **Be is the default for `#name`.** Rajesh chose this on 2026-12-12 over making `#name` always a child: the conversation becomes the agent, an icon in the header shows which, and `mode: ask` in an agent's file makes `#name` run a child instead.
- **One agent at a time in a conversation.** A second `#name` replaces the first; `#` alone drops it. It lasts until changed, never for one message only.
- **Skills may stack.** Loading a skill only adds text, so several can be active. The header shows one chip for the agent and one per loaded skill.

## 2. The agent file

`.agents/agents/<name>.md`: YAML frontmatter, then the agent's instructions as the body. This is Claude Code's format, so Claude-style files are read as they are.

| Field                     | Meaning                                                                                   |
| ------------------------- | ----------------------------------------------------------------------------------------- |
| `name`                    | Required. Letters, digits, `.`, `_`, `-`.                                                 |
| `description`             | Required. One line; it is what the model reads to choose the agent.                       |
| `tools`                   | Optional list. The agent's tools. Missing means the conversation's tools.                 |
| `model`                   | Optional. A model the agent runs on; `inherit` or missing means the conversation's model. |
| `skills`                  | Optional list. Skills loaded when the agent starts.                                       |
| `mode`                    | Optional: `be` or `ask`. Overrides the trigger rule above.                                |
| `maxTurns`                | Optional. A limit for Ask runs.                                                           |
| `tone`, `avatar`, `color` | Optional. The former persona fields: how it speaks and how it looks in the header.        |

Tool names in a file written for another tool (`Read`, `Grep`, `Glob`) are mapped to ours; an unknown name is ignored and shown as a warning on the agent.

## 3. How Be and Ask work

**Be.** Before the next message is sent, Core merges the agent into the conversation's configuration with Durable's `configure`: its instructions are added, its model replaces the conversation's if set, and its tools narrow the conversation's tools. The history stays. The user's text is sent as typed, without the `#name`. The same `configure` call already builds children in `apps/core/src/agents/use.ts` (`childChange`), and `#prepare()` in `conversation/host.ts` is where skills and mentions are expanded today (`#expandSkill`).

**Ask.** The existing `subagent` tool: a child conversation owned by the call, the agent's instructions plus the task as its message, the answer returned to the caller. It works today (`apps/core/src/tools/subagent.ts`, `agentTask` in `agents/use.ts`).

**Tools.** The three-level tool switches stay the ceiling. An agent's `tools` can narrow them and never turn on a tool that is switched off. If an agent lists a tool that is off, the header shows it as missing instead of failing silently.

## 4. Who calls whom

It goes both ways, in different forms.

- **Skill to agent.** The skill's text (or its `fork` and `agent` frontmatter, which `skills/skills.ts` already understands) tells the model to start agents with `subagent`. EGM's review does this in stages, with several reviewers in parallel. Its brainstorm skill is the Be case: the skill shapes the conversation you are in.
- **Agent to skill.** The agent's `skills` list loads those skills when it starts.
- **Agent to agent.** Only through `subagent` from a Be agent, with the same limits that children already have (no further subagents, no questions for the owner).

## 5. What the header shows

At the top of a conversation: the active agent (name, avatar, colour) and one chip per skill loaded so far, each with a tooltip. A missing tool shows as a small warning on the agent chip. Following the icon-first rule, no words except in tooltips. Skills already in a conversation are known from their `load_skill` calls; the active agent needs one small stored field per conversation.

## 6. What changes in Core

| Where                                     | Change                                                                                                                                       |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| `agents/scan.ts`                          | Roots become project `.agents/agents`, then `~/.agents/agents`, then the optional read-only extras. Drop `.workstation/agents`. Read `mode`. |
| `agents/personas.ts`, `agents/service.ts` | Fold persona fields into the agent (`personas.ts` is gone; `voice.ts` holds the tone wording). Saving writes to `~/.agents/agents`.          |
| `skills/skills.ts` (pattern)              | Copy `resolveSkills` for agents: three levels of switches.                                                                                   |
| `conversation/host.ts`                    | Resolve `#name` next to `#expandSkill`; for Be, merge with `configure`; store the active agent.                                              |
| `agents/use.ts`                           | `agentsList` lists only agents that are switched on; a tool-name map for foreign tool names.                                                 |
| Protocol and web                          | Header chips, an agents switch page like skills, a `#` picker in the composer.                                                               |

Durable has no registry for agents or skills. It provides prompt sections, tools and `configure`; the registry is ours, as it is for skills.

## 7. Decided

Rajesh decided these on 2026-12-12.

- **`tone` is free text.** `concise`, `friendly` and `formal` keep their canned wording; any other tone is used as written.
- **A `model` the owner cannot use is shown as missing**, like a tool: a warning on the agent's chip in the header, and the conversation's own model is used. `inherit` or no `model` means the conversation's own.
- **The project coordinator is not changed in this build.** It stays as the older note describes; whether it becomes an agent with `mode: be` is left for later. Its `persona` option now names an agent, whose `tone` and instructions it takes when the coordinator is made.

## 8. What was built

Where the build differs from the plan above, or adds to it:

- **Roots.** In order: project `.agents/agents` (folder up to the repository's root), `~/.agents/agents`, then the extras: project `.claude/agents`, `~/.claude/agents` and the `agents` folders of Claude plugins. The extras are two switches in Preferences › General (`agents.readClaude`, `agents.readPlugins`), both on. `.workstation/agents` and `.workstation/personas` are no longer read. Saving and removing write only `~/.agents/agents`; the Agents page lets those files be edited and others be copied there.
- **No persona kind.** `personas.ts`, `/api/personas` and the Personas page are gone. Their fields (`tone`, `avatar`, `color`) are on the agent. A `subagent` task starts with who the agent is, its tone and its instructions.
- **Switches.** `agents/switches.ts` copies `resolveSkills`: the defaults (`PUT /api/agent-defs/switches`), a project (`PUT /api/projects/:id/agents`) and a conversation (`PUT /api/conversations/:id/agents`, which answers with the conversation's setup). `GET /api/agent-defs` lists every agent with its switch; `?project=` and `?conversation=` apply the levels. `agentsList` and `subagent` see only agents that are on. The web app has an Agents page, a section in a project's settings and one in the setup sidebar, like skills.
- **`#name`.** `parseHash` in `agents/be.ts` reads it only at the start of a message, as `#name` followed by a space or the end, or a message that is only `#`. A `#` followed by a space is text, so a Markdown heading is not taken for it. `#expandSkill`'s neighbour in `conversation/host.ts` (`#hashCommand`) resolves it before skills are expanded, so `#critic $audit …` works. A missing or switched-off name is a 404, as for a skill.
- **Be.** The name is stored on the conversation (`ConversationInfo.agent`, which a fork keeps). Before each send, `#prepare` merges the agent with Durable's `configure`: instructions added after the conversation's own (the agent's who-it-is line, its tone, its instructions and the skills its `skills` list names), the model replaced when `model` names one the owner can use, and the tools narrowed. The text goes without `#name`; the owner still sees it as typed, and the title is taken without it.
- **Tools.** `agents/tools.ts` maps Claude's names: `Read`, `Write`, `Edit` and `Bash` to `read`, `write`, `edit` and `bash`; `Grep` and `Glob` to `read`, so a read-only agent is not handed the shell to search with; names of our own tools pass as they are. The result only narrows the conversation's tools. A listed tool that is switched off is reported as `off`, one that maps to nothing as `unknown`, and the header shows both as a warning.
- **Ask.** For an agent with `mode: ask`, the model gets "hand this to the agent with the subagent tool" followed by the text, and the existing `subagent` path does the rest. It needs the Subagents tools to be on (409 otherwise), a task after the name (400), and never changes the conversation. A lone `#name` for an Ask agent cannot be switched to.
- **A lone `#name` or `#`.** The message box sends no message: it calls `PUT /api/conversations/:id/agent` with the name, or with `null` to drop it. `GET` on the same path says how the active agent looks (name, description, face, colour, tone, skills, whether its model and tools are available, or `missing` when it is no longer found or switched off).
- **Message box and header.** A leading `#` opens the agents list (face, name, description, "Subagent" for Ask ones; a first row drops the active agent), and a leading `#name` is drawn as a marked word, in amber. The header shows the active agent's face, with a warning mark when something is missing, a menu to be itself again, and a violet chip for each skill loaded so far, read from the transcript (the model's `load_skill` calls, `$name` and `/skill:name`). Words are in tooltips only.

Not done: the project coordinator as an agent (section 7), and an Ask hand-over that does not depend on the model (`#name` for an Ask agent asks the model to call `subagent`).

## Sources

- EGM plugin: `agents/*.md` (name, description, license; no tools) and `.claude-plugin/agents/*.md` (adapters adding `tools`, `model`, `color`), listed in `.claude-plugin/plugin.json`. github.com/google/elephant-goldfish-model
- Core: `apps/core/src/agents/`, `tools/subagent.ts`, `skills/skills.ts`, `conversation/host.ts` as of 2026-12-12.
- Rajesh's messages in the thread "Study how EGM registers agents", 2026-12-12.

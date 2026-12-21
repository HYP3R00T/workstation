# Advanced controls, skills and workflows

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

A plan, not a build. It decides what each of the four layers (model, context, prompt, harness) shows per conversation and what lives in Preferences › Advanced, how skills are found and loaded, and how workflows work. Written 2026-12-11 from Durable 1.8.0's README, the installed code (`apps/core`, `apps/web`), Pi's coding-agent 1.9.1 docs, Claude Code's and Codex's skills docs, and a look at this machine's skill folders. Nothing was built or committed.

## 1. Where we stand

| Layer     | Durable gives                                                                                                                                                          | We expose today                                                                             | Gap                                                                         |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------- |
| Model     | Model and thinking level per conversation (`configure`), usage, retries, stream timeout                                                                                | Picker, thinking level, usage chip, retries preference                                      | Separate model for summaries and subagents; per-model limits                |
| Context   | `context()`, auto and manual compaction, reset with handoff, fork, `beforeCompact` hook                                                                                | Meter with system, tools, messages; auto-summarize switch; `/compact`, `/reset`, fork, edit | Finer breakdown, compaction settings, folder instruction files, skills cost |
| Prompt    | System sections, per-conversation `instructions`, hooks that change a request                                                                                          | Instruction layers (machine, project, section, conversation), tool description overrides    | Other stages' prompts are hard-coded; no view of the final prompt           |
| Harness   | Tools, deferred tools and `tool_search`, code mode, hooks (`afterRun`, `onYield`, `afterTools`, `beforeRequest`, `beforeTool`), subagents, timers, signals, task graph | Tool groups with three-level switches, `ask_human`, subagent, reminders, after-edit check   | No tool details view, no MCP, one hook only, no skills, no workflows        |
| Workflows | Tasks, timers (`sleepUntil`), signals, child tasks, subagents, parks; no cron, no skills                                                                               | Reminders only                                                                              | Whole mechanism (section 5)                                                 |

Durable has **no skill mechanism**. Pi's coding agent does, and it follows the shared Agent Skills format.

## 2. Sidebar or Advanced

One rule: the **right sidebar** shows what you would look at or change in the middle of a conversation, and only for that conversation. **Preferences › Advanced** holds defaults for new conversations, anything with code or long text, and authoring. Every sidebar switch has a level underneath (conversation, project, defaults), so a sidebar change never needs Advanced.

**Right sidebar**, dense and collapsible like the reference, each section a one-line header with a count that opens:

1. **Environment**: folder, machine, memory later.
2. **Context**: "7% used, 67K / 1M", a stacked bar, and an auto-compact row (Auto, or a percentage). Categories with tokens and percent: Messages, Tools, Skills, System prompt, Instructions, Folder files, then Free space and the compaction buffer. Each category row opens its items (the tools, the skills, the layers) with their sizes. The meter already splits system, tools and messages; the rest are estimates at four characters a token, said so in a tooltip.
3. **Tools**: groups with switches (exists). Deferred ones listed apart, as in the reference.
4. **Skills**: count, per-skill switch for this conversation, listing cost.
5. **Instructions**: layers (exists), each marked set or empty.
6. **Hooks and workflows**: only what is active for this conversation (check after edits, a running workflow), with Stop.

Each section's header has a small "Advanced" link to its Preferences page. Sections fold and remember their state per device. Collapsed, the whole panel is five lines.

**Preferences › Advanced**, a folding group of pages in the Machine list, each its own page:

| Page         | Holds                                                                                                                                                       |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| General      | Log level, retries, tool steps per answer (exists)                                                                                                          |
| Tools        | Every tool: group, default on or off for new conversations, description (editable), JSON schema, source, "Duplicate as script". MCP servers as groups later |
| Instructions | Every place text enters the prompt (section 3), viewable and editable, with Reset                                                                           |
| Skills       | Everything found, with scope, path, size, and default on or off (section 4)                                                                                 |
| Context      | Auto-compaction on or off and when, how much recent text stays, summary model and prompt, tool-output limits                                                |
| Hooks        | Built-in hooks with switches and settings; later declarative ones                                                                                           |
| Code mode    | On or off, memory limit, saved scripts                                                                                                                      |
| Workflows    | The workflow list, run history, triggers (section 5)                                                                                                        |

## 3. Instructions: every place text enters

The Instructions page is one table, in the order the model sees them. **Set by**: Workstation (fixed, read-only), Owner (editable here), Found (read from disk, read-only here).

| #   | Place                                                                        | Set by                   | Today                                               |
| --- | ---------------------------------------------------------------------------- | ------------------------ | --------------------------------------------------- |
| 1   | Workstation's own layer: where it runs, project, folders                     | Workstation              | Done                                                |
| 2   | Machine, coordinator or project, section, conversation layers                | Owner                    | Done                                                |
| 3   | Folder files: `AGENTS.md` or `CLAUDE.md` from the folder up to the repo root | Found                    | New; Pi and Claude Code both read them              |
| 4   | Skills list (names and descriptions)                                         | Found                    | New (section 4)                                     |
| 5   | Tool descriptions                                                            | Owner                    | Done, global only                                   |
| 6   | Tool group sections, such as code mode's                                     | Workstation, overridable | New                                                 |
| 7   | Compaction summary prompt                                                    | Owner                    | Hard-coded; Durable's `beforeCompact` can supply it |
| 8   | Handoff note after reset                                                     | Owner                    | Hard-coded                                          |
| 9   | Subagent task preface                                                        | Owner                    | Hard-coded                                          |
| 10  | Follow-up texts: failed check, reminder delivery                             | Owner                    | Hard-coded                                          |
| 11  | Workflow step prompts                                                        | Owner                    | In each workflow                                    |

Rules, for stability: every built-in text ships with its default and keeps it; an override is stored beside the preferences and shows "changed" with a diff and Reset; a Workstation upgrade that changes a default never overwrites an override but marks it "default changed". A "Final prompt" button on a conversation shows the exact text sent last, so every layer can be traced.

## 4. Skills

### How others find and load them

All three follow the Agent Skills format: a folder with `SKILL.md`, frontmatter `name` and `description`, optional `scripts/`, `references/`, `assets/`. Only name, description and path sit in the prompt; the model reads the body when the task matches (progressive disclosure).

|             | Where                                                                                                                     | Notes                                                                                                                  |
| ----------- | ------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Claude Code | `~/.claude/skills`, `.claude/skills` up to the repo root, nested folders on demand, plugin skills namespaced, enterprise  | Personal beats project; `disable-model-invocation`, `user-invocable`, `paths`; each listing capped at 1,536 characters |
| Codex       | `.agents/skills` from the folder up to the repo root, `~/.agents/skills`, `/etc/codex/skills`, bundled `.system`          | Off per skill in `config.toml`; list budget 2% of the window; same names are not merged                                |
| Pi          | `~/.pi/agent/skills`, `.pi/skills`, `~/.agents/skills`, `.agents/skills` up to the repo root, paths in settings, packages | Same name keeps the first and warns; `/skill:name` forces one; exports `loadSkills`                                    |

### On this machine (checked 2026-12-11)

- `~/.agents/skills`: 15 entries, 7 real (`commit-now`, `humanizer`, `imagegen`, `issue-to-pr`, `refine-issue`, `setup-github-project`, `setup-project-context`) and 8 symlinks. `~/.agents` is a git repo, so it is the owner's own skill library.
- `~/.codex/skills`: `commit-now`, `setup-egm-docs`, `shadcn`, `vercel-react-view-transitions`, the bundled `.system`, plus symlinks.
- `~/.pi/agent/skills` and `~/.hermes/skills`: only symlinks, the `omarchy*` skills, which also appear in the two folders above. There is no `~/.claude`.

So the same skill shows up under several roots: duplicates must collapse by real path, and a name seen twice must be reported, not silently dropped. Today Workstation detects none of this: no code mentions skills.

### Proposal

1. **A scanner in Core**, about 150 lines of our own, following the rules above (a folder with `SKILL.md` is a skill and not scanned deeper; symlinks followed; malformed files reported as problems, not hidden). Not Pi's `loadSkills`: it lives in the whole coding-agent package with its terminal dependencies.
2. **Roots, in precedence order**, nearest wins: project `.agents/skills` and `.claude/skills` (folder up to the repo root), then `~/.workstation/skills` (ours), `~/.agents/skills`, `~/.claude/skills`, `~/.pi/agent/skills`. Read-only. A same-name loser stays listed as "shadowed". Skill folders are never login files, so this does not break the rule on vendor credentials.
3. **Found but off**: vendor-managed roots (`~/.codex/skills`, `~/.hermes/skills`, Claude plugin skills) are listed under "Other places", off until the owner adds the root. They mostly duplicate the above.
4. **Switches at the existing three levels** (defaults, project, conversation; `null` inherits), same as tools. Default for a found skill is **on**; `disable-model-invocation` skills are off in the list but reachable by `/skill:name`.
5. **Loading**: a `skills` prompt section lists enabled skills as name, description, path (Pi's format, under a size budget that shortens descriptions first, then drops the least-recently-used with a warning). A `load_skill(name)` tool, in a Skills group on by default, returns the body and the folder's file list. It does not depend on `read`, so it works in a conversation with no folder. Scripts in a skill run only if `bash` is on. `allowed-tools` is ignored, as Pi does.
6. **Commands**: `/skill:name [text]` in the existing command registry.
7. **Skills page**: list with scope badge, path, size, switch, "Open file" (read-only view), problems. A refresh button and file watching later.

## 5. Workflows

Not a studio part: a workflow is a saved flow Core runs, which a studio may later ship.

### Options

| Option                                                | For                                                                                                                                          | Against                                                                                                                                                                                                                                |
| ----------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Embed n8n, Activepieces, Windmill, Node-RED or Kestra | Large ready-made catalog and editor                                                                                                          | A second runtime beside Durable (Docker or a server, n8n's fair-code licence, Windmill's AGPL), its own state and crash handling, no `ask_human`, no task tree, no per-conversation tool switches. Reachable later over MCP or webhook |
| Our own graph editor first                            | Looks like n8n                                                                                                                               | Largest UI cost, and the format would be fixed by the editor before we know the steps                                                                                                                                                  |
| **A flow file that Core runs as a Durable task**      | Reuses what is already built: crash recovery, timers, `ask_human`, subagents, the task panel and Stop. Editable as a file, project-shareable | We write the step runner; the visual editor comes later                                                                                                                                                                                |
| Code only (code mode scripts)                         | Most powerful                                                                                                                                | Opaque to the UI; right as one step kind, not the whole mechanism                                                                                                                                                                      |

**Recommendation: the flow file, with a "script" step for code.** n8n stays an optional outside system.

### Shape

- **A workflow** is a YAML file (`name`, `description`, `inputs`, `steps`, `triggers`) validated by a schema in `packages/protocol`. Found in `~/.workstation/workflows` and a project's `.workstation/workflows`, shown with scope like skills.
- **Steps run in order**, each named; a later step reads `{{steps.name.output}}` and `{{inputs.x}}`. Kinds, v1: `agent` (a prompt, optional model, tool set, skills and instructions; runs as a child conversation like `subagent`, returns its answer), `tool` (one tool with fixed arguments), `ask` (`ask_human`), `wait` (until a time or for a duration, `sleepUntil`), `script` (code mode). v2: `branch` (if on a step's output), `each` (for each item, in parallel with a limit), `workflow` (run another).
- **One task per run**, persisted, so a restart resumes at the step it was on. It appears in the task tree with Stop on the run and on its current step. Run history keeps each step's input, output and time.
- **Failure**: a failed step stops the run and asks you (`ask_human`: retry, skip, stop) before anything else; no automatic investigation, matching the supervisor rule.
- **Triggers, v1**: manual (button, `/workflow name`) and schedule (every N, daily at, one-off), run by a Core scheduler task that sleeps until the next time; Durable has no cron, so this is ours. Later: after a conversation's answer, a file change, a webhook (a signal).
- **Approval** is only the `ask` step, per the decision that there is no operational permission gate.
- **Skills versus workflows**: a skill advises the model; a workflow fixes the order. An `agent` step may load skills.

## 6. Build order and defaults

| #   | Build                                                                                                              | Default that makes it safe                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------ |
| 1   | Skills scanner, Skills page, `load_skill`, prompt section, `/skill:`, sidebar section                              | Found skills on; roots read-only; listing budget 2% of the window              |
| 2   | Sidebar restructure: collapsible sections, fuller context breakdown, auto-compact row                              | All sections open except Hooks; estimates labelled                             |
| 3   | Advanced as a folding group; Tools page (schema, source, description, defaults)                                    | Built-in code never edited; "Duplicate as script" is the escape                |
| 4   | Instructions page, including folder files and the hard-coded prompts moved to overridable defaults; "Final prompt" | Overrides stored apart from defaults, Reset everywhere                         |
| 5   | Context page (compaction settings, summary model and prompt)                                                       | Durable's own defaults until changed                                           |
| 6   | Workflows v1 (manual, schedule; agent, tool, ask, wait, script)                                                    | Every step off by default in tools it does not name; stops and asks on failure |
| 7   | Hooks and Code mode pages                                                                                          | Built-in hooks only; `beforeTool` not offered                                  |
| 8   | MCP servers as tool groups, deferred behind `tool_search`                                                          | Off until added                                                                |
| 9   | Workflows v2 (branch, each, sub-workflow), visual graph view, editor                                               | Read-only graph first                                                          |

Items 1 to 3 are independent of the Durable features thread and of each other; item 6 needs 3 to 5 only for its screens, not its engine.

## Open choices

- Decided 2026-12-11: found skills are on by default.
- YAML for workflows (one small dependency, readable prompts) against JSON (none).
- Decided 2026-12-11: `.claude/skills` and `~/.claude/skills` are scanned too; `~/.claude` now exists on this machine. Steps 1 to 3 are built; see [Tools and configuration](tools-and-configuration.md).
- Progress 2026-12-11: items 1 to 5 and 7 are built (Instructions, Context, Hooks and Code mode pages); workflows (6) are not started. Built only what Durable 1.8.0 supports: automatic summaries keep Durable's own prompt, tool output limits and saved scripts are not offered; see [Tools and configuration](tools-and-configuration.md).

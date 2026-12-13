# Scopes and settings

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

How Workstation places every Durable 1.8.0 option: which scope it belongs to, how a value is chosen when several levels set it, where it is shown, and what is still missing. The [Durable options map](https://claude.ai/artifact/9bk1eLkVaAuzuN6WzaBKmT) lists the options; this note decides how to expose them. Decided 2026-12-11 from Rajesh's ask.

## 1. The seven scopes

| Scope        | In Workstation                                                                                          | Stored in                                         |
| ------------ | ------------------------------------------------------------------------------------------------------- | ------------------------------------------------- |
| Storage      | The `~/.workstation` stores: Durable's SQLite file, preferences, credentials, logs                      | Files; chosen when Core starts                    |
| Backend      | One machine's Core: its Preferences, the Durable registry (installed tools, hooks) and harness settings | `preferences.json`, the workspace document        |
| Project      | A group of conversations with folders, a check command and its own switches                             | The workspace document                            |
| Conversation | One transcript and its `pi.agent` state: model, thinking, tools, instructions, folder, limits           | Durable's `pi.agent`, plus Workstation's own copy |
| Run          | One input to its final answer, possibly many requests                                                   | Not stored apart                                  |
| Turn         | One model request and its tool round                                                                    | Not stored apart                                  |
| Tool call    | One call of one tool                                                                                    | Not stored apart                                  |

## 2. Which value wins

- **Most specific wins.** For anything that can differ by level, the order is the machine's defaults, then the project, then the conversation. A level that says nothing (`null`) hands the choice to the level below it. Tools and skills already work this way.
- **Run, turn and tool-call settings are rules, not stores.** They are declared at the backend, project or conversation level and apply at that moment. Example: a per-tool rule "replay safe, output limit 20 KB" is set for the machine on the Tools page, may be overridden for a project, and applies to every call of that tool.
- **Storage settings** are chosen when Core starts and are never overridden.

## 3. What every setting declares

Each setting in `packages/protocol/src/settings.ts` declares the following metadata. It is additive: existing keys keep working.

- `scopes`: the levels that may set it, widest first.
- `applies`: when a change takes effect.
    - `live`: at once.
    - `next-request`: from the next model request or call.
    - `restart`: when Core starts.
    - `creation`: when a conversation or task is made.

Preferences shows a scope badge for each scope on every row, and a note on rows that apply on restart or at creation.

## 4. Sidebar or Advanced

The right sidebar is for frequent choices and for seeing what is happening. Everything else goes to Preferences › Advanced, with a scope badge on each setting.

| Right sidebar (per conversation)                   | Advanced (machine, some per project)                                |
| -------------------------------------------------- | ------------------------------------------------------------------- |
| Model and thinking (under the message box)         | Compaction thresholds and per-model overrides                       |
| Tool and skill switches                            | Per-tool rules (replay, execution, output limit, callers, deferred) |
| Instructions for this conversation                 | Stream, retry, queue and recovery settings                          |
| Summarize when full, tool steps per answer         | Hooks, code mode limits, client identity                            |
| Context meter and categories                       | Named texts, skill folders                                          |
| This conversation's compaction thresholds (folded) |                                                                     |

### What the sidebar shows, and what the panel shows (2026-12-11)

The sidebar is for a glance and the frequent switches; the panel is for heavier content. Nothing appears in both.

- **Header.** The model and its thinking level, then the project, the folder, how full the context is and what the conversation has spent (when it has). It replaces the Environment section.
- **Sections, folded or not, each with a one-line summary.** Context ("11% · 14.6K / 128K"; summarize when full, this conversation's thresholds folded, and a "Where it goes, in the panel" link), Tools ("6 of 12 on"; open by default), Skills ("15 of 15 on"; folded by default), Instructions ("1 set"; folded by default) and Hooks (when the project has a check command). Each section links to its Advanced page.
- **The panel.** Agents (subagents, background agents and tasks), Outputs (files written) and Context (the full breakdown and spending).
- Each device remembers which sections are open.

### Project settings (2026-12-11)

A page of Preferences, under Projects (since the information-architecture pass on 2026-12-11; it was a slide-over sheet before), opened from the Projects list, the project's ⋯ menu ("Project settings"), the gear in the setup sidebar's header, the settings search, or `/project` and the palette. Its header carries the "Project" scope chip. Each choice shows "Machine (…)" while it follows the machine, and a reset icon once the project sets its own.

- **Header.** Icon, name and folders; the pencil opens the project dialog for name, icon, colour and folders.
- **New conversations.** Model and thinking level, copied into each new conversation in the project.
- **Context.** Summarize when full and the three thresholds, between the machine's and a conversation's own (`compactionFor` in `conversation/workspace.ts`).
- **Hooks.** Review answers once (over the machine's hook setting) and the check-after-edits command.
- **Instructions.** The project's layer, saved when the field loses focus.
- **Tools and skills.** The project's switches over the machine defaults, with a reset to the machine's.

Section-level settings stay in the section's dialog. Folder instruction files show in the conversation's sidebar, not here.

## 5. Advanced, by area

The Advanced group lists its pages under five areas, in this order:

| Area       | Pages                      |
| ---------- | -------------------------- |
| General    | General                    |
| Prompt     | Instructions, Skills       |
| Tools      | Tools, Hooks, Code mode    |
| Context    | Context                    |
| Connection | Connection and reliability |

## 6. Split layout and the Agents panel

- **Default layout.** The right sidebar is hidden by default. The centre can split into two resizable panes: the conversation on the left and a panel on the right. A status-bar button and the "Show or hide the panel" command (Mod+Alt+J) toggle the panel, and each device remembers it.
- **Agents tab.** The conversation's running and finished subagents and its background tasks, as a tree, each with its state, its name and how long it has run. Running ones have Stop. Clicking a subagent opens its transcript, read-only, inside the panel, with a link back.
- **Outputs tab.** The files the conversation wrote or edited, taken from its `write` and `edit` calls. Core tracks no other kind of output.
- **Context tab.** The context bar and where it goes, category by category with each category's items, and what the conversation has spent. Read-only: its switches stay in the sidebar.
- **Subagent transcripts.** `GET /api/conversations/:id/agents` lists the child conversations a conversation owns. `GET /api/agents/:id/messages` pages a child's transcript, read-only. Children never appear in the conversation list.

## 7. Backlog, in order

| #   | Item                                                                     | Durable 1.8.0 limit                                                                |
| --- | ------------------------------------------------------------------------ | ---------------------------------------------------------------------------------- |
| 1   | Hooks: `onYield` reviewer pass; `afterTools` and `afterResponse`         | `beforeTool` and permission gates are not offered (Rajesh)                         |
| 2   | Compaction per model; thresholds per conversation                        | The summary model and the automatic summary prompt cannot be chosen                |
| 3   | Per-tool rules: replay, execution mode, output limits, callers, deferred | Set by re-registering the tool through `wrapTool`; applies from the next call      |
| 4   | Stream, retry, queue and recovery settings                               | `headers` and `metadata` not offered: they could carry secrets                     |
| 5   | Client identity: turn off the pi attribution header                      | Read when Core starts; Durable's default stays                                     |
| 6   | Background subagents (spawn, message, wait, stop, list)                  | Owned by a background anchor task, as in Durable's example 22                      |
| 7   | Repeating reminders                                                      | Durable has no cron: our own task sleeps until each next time                      |
| 8   | Images in a new conversation's first message                             | —                                                                                  |
| 9   | Tool cards with details and diagnostics                                  | The tool steps showed neither; durations and remarks were added, `details` was not |

## 8. Exposed on 2026-12-11

Which map rows are now exposed, and what was left out.

| #   | Item                           | Where                                             | Left out                                            |
| --- | ------------------------------ | ------------------------------------------------- | --------------------------------------------------- |
| 1   | `onYield` review               | Advanced › Hooks; its prompt under Instructions   | `afterTools`, `afterResponse`: no safe built-in use |
| 2   | Thresholds per conversation    | Sidebar › Context › Thresholds                    | Per-model overrides                                 |
| 3   | Per-tool rules                 | Tools page, each tool, for the machine            | `callers`; rules per project or conversation        |
| 4   | Stream, retry, queue, recovery | Advanced › Connection and reliability             | Headers and metadata                                |
| 5   | Client identity                | Advanced › Connection and reliability             | —                                                   |
| 6   | Background agents              | `background_agent` tool; Agents panel             | —                                                   |
| 7   | Repeating reminders            | `schedule_reminder`; Agents panel                 | Repeats more often than every 5 minutes             |
| 8   | Images in a first message      | The new conversation's message box                | —                                                   |
| 9   | Tool durations and remarks     | Tool lines in the transcript and the Agents panel | Each tool's `details`; `nestedTools`                |

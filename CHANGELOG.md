# Changelog

All apps and packages in this repository share one version and are released together.

## 0.1.0 - 2026-12-21

The first release: everything built on `dev` since the repository started, merged into `main`.

### Core

- Core service on Pi's model registry: data folder, sign-in, HTTP API, redacted log, machine preferences and graceful stop.
- Projects, conversations, Athena and per-project coordinators with workers, a work ledger, a shared inbox and a status note per project.
- Agents built from primitives with profiles and personas; one switchable tool set for every agent; skills, prompts and built-in skills.
- Tools: ask, subagents, reminders, checks and reviews, admin tools with Admin mode tiers, web search and page reading, and delegation to external coding agents (off by default).
- Schedules, secrets agents use by name, usage tracking, git activity, branches and GitHub items, and one dev worktree per repository.
- Worker grading against tool calls, cheapest-model-first with escalation, and learning after each coordinator turn.

### Web app

- Shell with sidebar, status bar, command palette, key bindings, back and forward navigation, focus mode and notifications.
- Chat built on AI Elements patterns, with tool steps, ask cards, delegation and usage cards, side chat, and split view with a second conversation beside the main one.
- Home, project overview and board, Inbox, Schedules, Usage, and an integrated terminal with saved commands.
- Preferences: models and providers, agents, skills, tools, personalization, shortcuts, and Appearance with built-in and custom themes.

### Studios

- Studio loader in Core and the app, and the video studio: notes pinned to moments, with an agent making the next version.

### Packages

- `@workstation/protocol` for shared schemas, `@workstation/ui` for shared components and a gallery, and `@workstation/studio-api` for studios.
- `ws`, Workstation in a terminal.

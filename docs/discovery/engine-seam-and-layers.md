# Engine seam and layers

How Core stays upgradable when Pi Durable and the other Pi packages change. Discussed with Rajesh on 2026-12-13. Decisions agreed item by item; the first build pass is described under Built, uncommitted.

## Why

Durable's changelog has breaking changes in 1.6.0, 1.6.1 and 1.8.0 (tagged parks, tagged wraps and hook results, a stored-string format change). Expect more. The goal is that a Durable upgrade touches one small place, not every feature.

## Layers

| Layer                  | What                                                                                                                 | Rule                                                 |
| ---------------------- | -------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------- |
| L0 Pi packages         | `pi-durable`, `pi-ai`, `pi-schema`, `pi-codemode`, `chord`                                                           | Pinned to exact versions. Upgraded on purpose.       |
| Engine                 | The only code that imports L0                                                                                        | Translates Pi's shapes to ours and back. Small.      |
| L1 Kernel              | Host, projects and sections, auth, providers, REST and SSE, the three-level switch resolver, `ask_human`, `subagent` | Uses our own types only.                             |
| L2 Built-in extensions | Browse, reminders, delegate, admin, checks, review, skills, code mode, tool search                                   | Load through the same contract as plugins. Optional. |
| L3 External            | MCP servers, skills (including Pi packages' `skills/`), a Pi plugin shim, later user tools                           | Talk only to our extension contract.                 |

## Rules

1. Pi packages are imported only in the engine. Everything above uses our types (conversation, item, tool, hook).
2. Pass through, don't mirror. Do not rebuild a Durable setting as our own setting unless we need to change its meaning. Show the rest generically or leave them out.
3. One extension contract. The engine turns it into Durable's `defineExtension`, so built-ins, MCP and a Pi shim differ only in where they come from.
4. Upgrade routine: bump the pin, run the conformance suite (controls and recovery tests), read the changelog's breaking section, fix the engine.

## Where we are now (measured 2026-12-13)

- 25 non-test files in `apps/core` and `packages/protocol` import Pi packages, about 60 import lines. `conversation/host.ts` (10), `tools/catalog.ts` (6), `providers/stub.ts` (4) and `tools/background-agents.ts` (4) are the heaviest. The web app imports none.
- `conversation/host.ts` is 3.6k lines and does the Durable-to-protocol translation together with our own features.
- `conversation/harness-settings.ts` mirrors Durable's harness settings one by one.

## Audit list (for review, nothing decided)

| Item                                                       | Proposal                                                                                                                                                                                                                                                                                                                                                                                                                                    | Reason                                                         |
| ---------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| `host.ts`                                                  | **Decided 2026-12-13:** split along the engine seam, cut nothing. About 1.3k lines (`Channel`, one conversation, subagents, controls) go behind the engine; about 2.2k lines of our own configuration (workspace, models, tool switches, skills, agents, prompt texts) become small modules the host calls                                                                                                                                  | Big because it serves the web app                              |
| `mapping.ts`                                               | **Decided 2026-12-13:** moves into the engine. It keeps only the generic entries (messages, compaction, reset). Each extension may bring its own "how to show my entries" function through the extension contract, so checks supplies its own and the engine names no extension                                                                                                                                                             | Pure Durable-to-protocol translation                           |
| `harness-settings.ts` and the Advanced pages               | **Decided 2026-12-13:** keep the queue modes (steering, follow-up, after-failed-run) as proper controls. Stream, retry and recovery knobs become one "Engine overrides" box that takes Durable's own setting names and passes them through                                                                                                                                                                                                  | Each mirrored setting is an upgrade cost                       |
| `subagent` and `background_agent`                          | **Decided 2026-12-13:** keep two tools (different jobs: hand off and wait, versus a lifecycle of spawn, message, wait, stop, list), share one child-agent helper for creating, configuring and waiting on the child. Not merged, because one many-mode tool is harder for the model                                                                                                                                                         | Duplicated child-handling code                                 |
| `delegate` (1.3k lines)                                    | **Decided 2026-12-13:** move to L2 as an optional built-in, same code, off by default. Later, once a plugin loader exists, it can become an external plugin                                                                                                                                                                                                                                                                                 | Composable from `bash` plus a skill                            |
| `admin_*`                                                  | **Decided 2026-12-13:** a separate built-in collection of Core's own tools, offered only to the global coordinator and, scoped to its project, to a project coordinator. Not a switch other conversations can turn on, and not an MCP server. It lives behind the manifest like other built-ins so the kernel stays small                                                                                                                   | Not a primitive                                                |
| `list_files`, `search_files`                               | **Decided 2026-12-13:** delete (code removal waits for the agreed batch). `bash` and `read` cover them; a conversation with `bash` off loses folder browsing                                                                                                                                                                                                                                                                                | Composable from `bash`; value is read-only use with `bash` off |
| `load_skill`                                               | **Decided 2026-12-13:** delete; use what Pi does. The skills list gives each skill's file path and the model uses `read`. Consequence: a conversation with the folder tools off cannot use skills                                                                                                                                                                                                                                           | The model can `read` a SKILL.md                                |
| `schedule_reminder`, checks, review                        | **Decided 2026-12-13:** delete all three (code removal waits for the agreed batch). Rajesh does not need them. Because checks goes, mapping loses its one extension special case, and the "extension brings its own entry renderer" idea from item 2 stays in the contract for future extensions                                                                                                                                            | Optional behaviour                                             |
| Prompt overrides, per-tool rules and description overrides | **Decided 2026-12-13:** delete (code removal waits for the agreed batch). Core's own prompt texts and tool descriptions become fixed; anyone who wants control writes their own instructions and skills. The owner's own instruction layers (machine, project, section, conversation) are a different feature and stay. Durable's per-tool options (replay, execution mode, limits, deferred) go too, or fold into the Engine overrides box | Unverified; may be unused                                      |

## Built (2026-12-13, uncommitted)

- Deleted: `list_files`, `search_files`, `load_skill`, `schedule_reminder`, the checks and review hooks, prompt overrides, tool description and rule overrides, the Hooks preferences tab, project check command and review choice. Core's skills list is offered with `read`, and the web header detects a loaded skill from a `read` of its SKILL.md.
- `apps/core/src/engine/`: one re-export file per Pi package entry point, plus `durable-info.ts` (version and folder), `mapping.ts` and `channel.ts` (one watched conversation). `engine/seam.test.ts` fails if any other Core file imports a Pi package.
- `apps/core/src/builtins/`: `delegate` and `admin` with a manifest (`BUILTINS`: id, audience, file, group factory). The tool catalog builds its groups from the list.
- `tools/child-agent.ts`: `createChild`, `textOf`, `withPreface`, shared by `subagent` and `background_agent`, which stay two tools.
- Harness settings: the queue modes stay; stream, retry, restart and progress settings are one JSON preference, "Engine overrides", passed to Durable unchanged.
- `builtins/kernel.ts` is the one door the kernel uses into the built-ins (delegate, admin); `builtins/door.test.ts` fails if anything else outside `builtins/` reaches into them. Core 174 tests and web 62 tests pass; typecheck is clean.

## Still open

- `host.ts` is 2.8k lines (was 3.6k). Moved out: the one-conversation `Channel` (`engine/channel.ts`), the skill folders and files (`conversation/skills-admin.ts`), the agent folders and delegation order (`conversation/agents-admin.ts`), and the three-level switches, now one generic method for tools, skills and agents. Still in the class: the workspace (projects, sections, conversations), models, and the controls.
- No loader for outside extensions yet: manifest, import from a folder, switches, review. MCP, Pi skills and the Pi shim wait for it.
- Older notes (tools-and-configuration, tooling-map, advanced-controls, durable-coverage) still describe the deleted features.

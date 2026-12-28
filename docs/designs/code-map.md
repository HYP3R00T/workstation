# Code map

Where things are and where new code goes. The aim is that a person or an agent finds the right file from its name and reads little else to change it.

## Packages

| Package               | What it is                                                                                       |
| --------------------- | ------------------------------------------------------------------------------------------------ |
| `apps/core`           | Core: the one background process. Agents, conversations, sign-in, HTTP and events, files         |
| `apps/web`            | The web app: a static page that Core serves                                                      |
| `apps/desktop`        | The desktop app: a window on that page, and the first screen where Core is missing or stopped    |
| `apps/android`        | The Android app: projects, conversations and studios on a phone, from Core on the computer       |
| `packages/protocol`   | What Core and the web, desktop and Android apps say to each other, and the declared settings     |
| `packages/ui`         | Components any project could use. Imports nothing else of this workspace                         |
| `packages/studio-api` | The types a studio is written against                                                            |

## Rules

`structure.test.ts`, in the root folder, checks these in every test run:

- A source file stays under 600 lines. The few long ones are named in the test: lists, drawings and a shadcn file.
- No files import each other in a circle.
- In the web app each layer uses only the ones below it: `lib`, `state`, `commands`, `components`, `features`, `app`. Features use each other one way.
- Core's folders use each other one way. The exception is `builtins` and `tools`: one holds tools and the other lists them.

Three more tests guard one boundary each: only `apps/core/src/models/engine` imports Pi packages (`models/engine/seam.test.ts`), the rest of Core reaches a built-in through `agent/builtins/kernel.ts` (`agent/builtins/door.test.ts`), and `packages/ui` stays independent (`independence.test.ts`).

Name a file for the one thing it holds, and begin it with a comment that says what that is. When a file grows past its topic, split it by topic. When two folders need the same thing, move it down a layer instead of importing across.

## Core

| Folder                                 | What is in it                                                                                                     |
| -------------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `main.ts`, `core.ts`                   | Starting and stopping                                                                                             |
| `http/`                                | The router and one file of routes per topic in `routes/`                                                          |
| `auth/`                                | Who may use Core's address: the owner token, login links, and browsers and phones that ask to sign in             |
| `conversation/`                        | Conversations and the workspace. `host/` has one file per thing the host does; `host.ts` joins them               |
| `provenance/`                          | The envelope around each message, which tells the model who sent it and how far it is trusted                     |
| `prompts/`                             | Workstation's own texts to models, and the prompts the owner saved                                                |
| `engine/`                              | The only code that imports Pi                                                                                     |
| `claude-code/`                         | The installed Claude Code as a model provider, and the setting for what agents run on ([Running on Claude Code](claude-code.md)) |
| `tools/`, `builtins/`                  | The tools agents call: `bash` with its background commands, `wait`, `agent` and `ask_human` in `tools`; admin, abilities, schedule, studios, hooks, trace, models, web, search, browser, artifacts, cards and afresh in `builtins` |
| `agents/`, `skills/`, `profiles/`      | Finding agent files and skills; Workstation's own three profiles                                                  |
| `hooks/`                               | Finding, agreeing to and running the owner's hooks                                                                |
| `providers/`, `usage/`                 | Model providers and their sign-ins; tokens, cost, subscriptions and spending limits                                          |
| `computers/`                           | Other computers of the owner's, and running a command on one over ssh ([Safety](safety.md#another-computer))       |
| `machine/`                             | This computer: its load and programs, the agents' browser, opening terminals and editors, start at login; and Core's side of backups and updates |
| `media/`                               | Engines for speech and video ([Sound and video](media.md))                                                         |
| `scripted/`                            | The scripted model that tests and drills run on                                                                   |
| `testing/`                             | What tests share: helpers, and stand-ins for model providers, Claude Code and the app                             |
| `studios/`                             | The studio loader                                                                                                 |
| `tasks/`                               | The owner's tasks and parked ideas                                                                                |
| `widgets/`                             | Where widgets sit, and the owner's own ones with their data and commands                                          |
| `artifacts/`                           | Pages agents made to look at, and their versions ([Artifacts](artifacts.md))                                      |
| `search/`                              | Notes and documents in the search index, and search by meaning                                                    |
| `storage/`, `preferences/`, `secrets/` | Files on disk, settings, secrets                                                                                  |
| `logging/`                             | Core's log, with secrets removed                                                                                  |
| `files/`                               | Folders and files: pickers, git summaries, terminals, documents as text, copies for undo                          |
| `pack/`, `lifecycle/`, `cli/`          | Making the package; installing, moving and going back; the command `workstation` ([Parts](parts.md))              |
| `worktrees/`                           | Dev worktrees and finished work                                                                                   |
| `dev/`                                 | Workstation Dev: its fence, its desktop window, and starting it for Athena ([Development](../development.md#workstation-dev)) |
| `fence/`                               | What keeps agents' programs and Core's own file reads away from Core's keys ([Safety](safety.md)), and to their share of the computer ([Limits](limits.md)) |
| `shared/`                              | Small things several folders need                                                                                 |

## The web app

| Folder        | What is in it                                                                             |
| ------------- | ----------------------------------------------------------------------------------------- |
| `lib/`        | Plain helpers. `api.ts` is the only way to call Core                                      |
| `state/`      | What the whole page knows: the workspace, preferences, the tabs, the connection           |
| `commands/`   | The command registry and key bindings                                                     |
| `components/` | Pieces several features draw, such as Markdown, faces, dialogs and settings rows          |
| `features/`   | One folder per part of the app                                                            |
| `app/`        | The window: its tabs, what fills each side of one, the status bar                         |

Switches for tools, skills and agents are drawn by `features/switches` at every level. Do not write another list of them.

## The Android app

| Folder            | What is in it                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `src/app/`        | The screens, one file each. A file's path is the screen's address                              |
| `src/components/` | Pieces the screens draw, such as rows, faces, sheets and questions                             |
| `src/lib/`        | What is not drawn. `server.ts` sends requests to Core, and `line.ts` keeps the live line to it |
| `e2e/`            | The end-to-end test: the app in an emulator against a scripted Core                            |

It is a pnpm workspace of its own, with its own lockfile, and takes only `packages/protocol` from the others ([The Android app](parts.md#the-android-app)).

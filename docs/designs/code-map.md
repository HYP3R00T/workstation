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
- In Core each group uses only the ones below it when it runs ([Core](#core)); a type may come from above. The folders in a group use each other one way. The exception is `builtins` and `tools`: one holds tools and the other lists them.

Three more tests guard one boundary each: only `apps/core/src/models/engine` imports Pi packages (`models/engine/seam.test.ts`), the rest of Core reaches a built-in through `agent/builtins/kernel.ts` (`agent/builtins/door.test.ts`), and `packages/ui` stays independent (`independence.test.ts`).

Name a file for the one thing it holds, and begin it with a comment that says what that is. When a file grows past its topic, split it by topic. When two folders need the same thing, move it down to the lowest group that needs it instead of importing across.

## Where to look for…

Paths without a package are in `apps/core/src`.

| To change                                     | Look in                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| A tool for agents, or add one                 | `agent/builtins/`, a folder each; `agent/builtins/index.ts` lists them, `agent/builtins/lent.ts` holds what Core lends them |
| Files, commands, `wait`, `agent`, `ask_human` | `agent/tools/`; `agent/tools/groups.ts` lists every group                                        |
| Which tools are on, and where                 | `agent/tools/catalog.ts`, `conversation/runs/run-config.ts`                                      |
| What an agent is told                         | `agent/profiles/*.md` for the three profiles, `conversation/instructions/` for the layers, `base/prompts/registry.ts` for Core's other texts |
| An address of the API                         | `http/routes/`, a file per topic; its types in `packages/protocol/src`; called with `apps/web/src/lib/api.ts` |
| Signing in                                    | `safety/auth/`, `http/sign-in.ts`                                                                |
| A setting                                     | Declared in `packages/protocol/src/settings.ts`, drawn by `apps/web/src/features/settings/preferences`; conversations read theirs in `conversation/followed.ts` |
| What a studio can do                          | `packages/studio-api/src/index.ts` for its types, `apps/studios/inside/runner.ts` for its side, `apps/studios/process/` for Core's |
| A model provider                              | `models/providers/host.ts`; the owner's own in `models/providers/own-providers.ts`               |
| Claude Code                                   | `models/claude-code/claude-code.ts`, one running session in `models/claude-code/session/`        |
| A step of an update                           | `install/lifecycle/update.ts` gets the version ready, `install/lifecycle/switch.ts` moves to it; `cli/update.ts` runs them |
| A command of `workstation`                    | `cli/workstation.ts`                                                                             |
| How Core starts and stops                     | `core.ts` for the order, `start/` for each step                                                  |
| Where something is on disk                    | `base/storage/home.ts`                                                                           |
| A part of the page                            | `apps/web/src/features/`, a folder each                                                          |
| What the scripted model answers in tests      | `models/scripted/answers.ts`                                                                     |

## Core

`apps/core/src` has eleven groups, here from the bottom up. Each uses only the ones above it in this list, so `base` needs nothing and `cli` may use everything.

| Group           | What it is for                                                                   |
| --------------- | -------------------------------------------------------------------------------- |
| `base/`         | What everything stands on: files on disk, settings, secrets, the log             |
| `safety/`       | Who may use Core, and what agents and their programs may reach                   |
| `computer/`     | This computer and the owner's others: files, git, programs, the browser, search  |
| `models/`       | Everything that answers: model providers, Claude Code, sound; and what they cost |
| `install/`      | Making the app, installing and updating it, backups, and Workstation Dev         |
| `agent/`        | What an agent is and can do: instructions, skills, tools, hooks                  |
| `conversation/` | Conversations and the workspace, where agents run                                |
| `apps/`         | What people see besides the chat: studios, widgets, artifacts                    |
| `http/`         | Core's web address                                                               |
| `start/`        | Starting and stopping Core, one file per step                                    |
| `cli/`          | The command `workstation`, and the programs that run apart from Core             |

Beside them are `main.ts`, which runs Core, `core.ts`, which lists the steps of its start in `start/`, and `testing/`, what tests share: helpers, and stand-ins for model providers, Claude Code and the app. `main.ts` and `cli/` keep their paths, since installed versions call them when they update.

### `base/`

| Folder         | What is in it                                                                                    |
| -------------- | ------------------------------------------------------------------------------------------------ |
| `storage/`     | Where everything is on disk, and how it is read and written: `home.ts` has each path, `json-file.ts` reads a file that may be damaged, `activity-log.ts` keeps what happened for the Activity page |
| `preferences/` | The settings                                                                                     |
| `secrets/`     | The owner's secrets, encrypted                                                                   |
| `logging/`     | Core's log, with secrets removed            |
| `prompts/`     | Workstation's own texts to models, and the prompts the owner saved                               |
| `provenance/`  | The envelope around each message, which tells the model who sent it and how far it is trusted    |
| `shared/`      | Small things several folders need                                                                |

### `safety/`

| Folder   | What is in it                                                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------ |
| `auth/`  | Who may use Core's address: the owner token, login links, and browsers and phones that ask to sign in              |
| `fence/` | What keeps agents' programs and Core's own file reads away from Core's keys ([Safety](safety.md)), and to their share of the computer ([Limits](limits.md)) |

### `computer/`

| Folder       | What is in it                                                                                                |
| ------------ | ------------------------------------------------------------------------------------------------------------ |
| `machine/`   | This computer: its load and programs, the agents' browser, opening terminals and editors                     |
| `files/`     | Folders and files: pickers, git summaries, terminals, documents as text, copies for undo                     |
| `computers/` | Other computers of the owner's, and running a command on one over ssh ([Safety](safety.md#another-computer)) |
| `worktrees/` | Dev worktrees and finished work                                                                              |
| `search/`    | Notes and documents in the search index, and search by meaning                                               |

### `models/`

| Folder         | What is in it                                                                                                                    |
| -------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| `engine/`      | The only code that imports Pi                                                                                                    |
| `providers/`   | Model providers and their sign-ins                                                                                               |
| `claude-code/` | The installed Claude Code as a model provider, and the setting for what agents run on ([Running on Claude Code](claude-code.md)) |
| `usage/`       | Tokens, cost, subscriptions and spending limits                                                                                  |
| `media/`       | Engines for speech and video ([Sound and video](media.md))                                                                       |
| `scripted/`    | The scripted model that tests and drills run on                                                                                  |

### `install/`

| Folder       | What is in it                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `pack/`      | Making the package ([Parts](parts.md))                                                                                       |
| `lifecycle/` | Installing, updating and going back; backups and restoring them. It works while Core is stopped                              |
| `running/`   | The running Core's side of that, for Preferences: looking for updates, starting them and backups, start at login             |
| `dev/`       | Workstation Dev: its fence, its desktop window, and starting it for Athena ([Development](../development.md#workstation-dev)) |

### `agent/`

| Folder      | What is in it                                                                                                                             |
| ----------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| `agents/`   | Finding agent files, and becoming one                                                                                                     |
| `profiles/` | Workstation's own three profiles                                                                                                          |
| `skills/`   | Finding skills                                                                                                                            |
| `tools/`    | The list of tools, and those close to a run: `bash` with its background commands, `wait`, `agent`, `ask_human`, the owner's own and MCP servers |
| `builtins/` | The other tools, a folder each, such as `browser`, `schedule`, `studios` and `web`; `kernel.ts` is the way in from outside, `lent.ts` what Core lends them |
| `hooks/`    | Finding, agreeing to and running the owner's hooks                                                                                        |
| `tasks/`    | The owner's tasks and parked ideas                                                                                                        |

### `apps/`

| Folder       | What is in it                                                            |
| ------------ | ------------------------------------------------------------------------ |
| `studios/`   | The studio loader                                                        |
| `widgets/`   | Where widgets sit, and the owner's own ones with their data and commands |
| `artifacts/` | Pages agents made to look at, and their versions ([Artifacts](artifacts.md)) |

### `conversation/`

`host.ts` is the way in: it joins the pieces, one per topic. A piece reaches the others through `host`.

| Folder          | What is in it                                                                                                 |
| --------------- | ------------------------------------------------------------------------------------------------------------- |
| `host/`         | What the pieces stand on: opening Durable and the tools, the workspace record, what the admin tools get      |
| `workspace/`    | Projects, sections and conversations: made, moved, archived, deleted; their folders and switches              |
| `messages/`     | Sending, the live stream a client follows, search, and a conversation as a document                          |
| `runs/`         | An answer while it runs: what it runs with, its models, its record, summaries, and stopping everything        |
| `questions/`    | Questions for the owner, and the Inbox                                                                       |
| `workers/`      | Work handed out: the ledger, the workers' folders and turns, their reports and grades, and merges             |
| `coordinators/` | Athena and the projects' Leads: their files, notes and briefing, and the daily brief                          |
| `instructions/` | What an agent is told, layer by layer, and the preview of it                                                  |
| `abilities/`    | Skills, agents and tools as the owner manages them: found, switched, written; becoming an agent with `#name`  |
| `hooks/`        | The owner's hooks at their moments ([Hooks](hooks.md))                                                        |
| `learning/`     | What past work shows: habits, reviews, and the changes they suggest ([Learning](learning.md))                 |
| `changes/`      | Undo for files agents changed, the history of what shapes the agents, versions of the owner's folder          |
| `usage/`        | What answers cost and came to, and work at a spending limit                                                   |
| `claude-code/`  | What Claude Code is told of the conversations it runs                                                         |

### The folders of `studios/` and `claude-code/`

In `apps/studios/`, `host.ts` is the loader and `studio.ts` one studio.

| Folder      | What is in it                                                                                      |
| ----------- | -------------------------------------------------------------------------------------------------- |
| `folders/`  | Where studios are: finding, adding and making one, save points, and its data as a file              |
| `build/`    | Making its screens, pages, styles and widgets ready to show                                         |
| `process/`  | Its own process, from Core's side: starting it, calling it, letting it rest                         |
| `inside/`   | What runs in that process: its jobs, database and undo                                              |
| `exchange/` | What it asks for, brings, offers to agents and shares with other studios                            |
| `add-ons/`  | Add-ons from a link, and sharing one's own                                                          |
| `template/` | What a new studio starts as                                                                         |

In `models/claude-code/`, `claude-code.ts` is the provider and `program.ts` the installed `claude`.

| Folder         | What is in it                                                                                     |
| -------------- | ------------------------------------------------------------------------------------------------- |
| `session/`     | One running Claude Code: its start, messages, steps and tools, and going on with a saved one       |
| `helpers/`     | Its helpers: what they are, did and spent                                                          |
| `connections/` | Its MCP servers and connectors: listing, adding and signing in                                     |
| `accounts/`    | The accounts, and what is used of each plan                                                        |
| `own-things/`  | The owner's own hooks, skills and plugins                                                          |

### `http/`

`handler.ts` takes each request: who calls (`caller.ts`), signing in (`sign-in.ts`), the page's files (`app-files.ts`), and else the router, with one file of routes per topic in `routes/`.

## The web app

| Folder        | What is in it                                                                             |
| ------------- | ----------------------------------------------------------------------------------------- |
| `lib/`        | Plain helpers. `api.ts` is the only way to call Core                                      |
| `state/`      | What the whole page knows: the workspace, preferences, the tabs, the connection           |
| `commands/`   | The command registry and key bindings                                                     |
| `components/` | Pieces several features draw, such as Markdown, faces, dialogs and settings rows          |
| `features/`   | One folder per part of the app                                                            |
| `app/`        | The window: its tabs, what fills each side of one, the status bar                         |

Switches for tools, skills and agents are drawn by `features/agent/switches` at every level. Do not write another list of them.

## The desktop app

Its code is `apps/desktop`. At the top of `src/`, `main.ts` starts the app, `preload.ts` and `bridge.ts` are what its pages may ask of it, `arguments.ts` is what it may be started with, `places.ts` where it keeps what, and `log.ts` what it did. The folders use each other from the bottom of this table up, and all may use `bridge.ts`, `arguments.ts`, `places.ts` and `log.ts`:

| Folder              | What is in it                                                                                                      |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ |
| `src/window/`       | The window (`window.ts`), its way to the page (`opening.ts`), the question about unsent files (`leaving.ts`), the answers to its pages (`requests.ts`), keys and spelling |
| `src/scrolling/`    | Scrolling with the middle mouse button; `in-each-frame.ts` runs among the page's own code                          |
| `src/find/`         | Finding text in the page: the bar, and the small page in it                                                        |
| `src/first-screen/` | What shows while there is no page: its words (`screens.ts`) and the small page that draws them                     |
| `src/core/`         | Finding, installing, starting and signing in to Core, through the command `workstation`                            |
| `src/safety/`       | What a page may reach                                                                                              |
| `scripts/`          | `pack.ts` makes the app's file. Computers that build from the source call it by this path                          |
| `e2e/`              | The tests of the packed app, on an invisible desktop ([Development](../development.md#tests))                      |

How it works with Core is in [Parts](parts.md#a-desktop-app).

## The Android app

| Folder            | What is in it                                                                                  |
| ----------------- | ---------------------------------------------------------------------------------------------- |
| `src/app/`        | The screens, one file each. A file's path is the screen's address                              |
| `src/components/` | Pieces the screens draw, such as rows, faces, sheets and questions                             |
| `src/lib/`        | What is not drawn. `server.ts` sends requests to Core, and `line.ts` keeps the live line to it |
| `e2e/`            | The end-to-end test: the app in an emulator against a scripted Core                            |

It is a pnpm workspace of its own, with its own lockfile, and takes only `packages/protocol` from the others ([The Android app](parts.md#the-android-app)).

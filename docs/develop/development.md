---
title: Development
description: Setting up, the tasks, the tests, Workstation Dev, and the checks before a change goes in.
order: 1
---

Run commands from the repository root with mise activated. Mise resolves the tool versions recorded in [`mise.lock`](../../mise.lock).

For how agents develop Workstation, see [Working on Workstation from inside Workstation](../../AGENTS.md#working-on-workstation-from-inside-workstation).

## Setup

1. Install Git and [mise](https://mise.jdx.dev/).

2. Activate mise with `eval "$(mise activate bash)"` in Bash or `eval "$(mise activate zsh)"` in Zsh.

3. Review [`mise.toml`](../../mise.toml), then install the tools and Git hooks.

    ```sh
    mise trust mise.toml
    mise install
    prek install
    pnpm install
    pnpm --dir apps/android install
    ```

   The Android app has packages of its own. Without them, an editor marks its imports as errors.

The Bash shell-entry hook also registers missing Git hooks when mise is activated.

## Tasks

| Command                | What it does                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `mise run dev`         | Starts Core and the page of [Workstation Dev](#workstation-dev) together: the one to use              |
| `mise run dev:core`    | Starts Core of [Workstation Dev](#workstation-dev) alone                                              |
| `mise run dev:web`     | Starts its page, after `dev:core`                                                                     |
| `mise run dev:desktop` | Opens its desktop app, and starts Core and the page when they do not run: the app shows the live page |
| `mise run dev:stop`    | Stops all of Workstation Dev, and nothing of the installed one                                        |
| `mise run dev:website` | Starts the [website](../../website), at <http://localhost:4321>. It needs nothing of Workstation Dev     |
| `mise run check`       | Runs every prek hook, the type checks, the tests and the build, one after another                     |

These seven are all there is in [`mise.toml`](../../mise.toml). Started by an agent, `dev:website` goes on in the background, as Astro does then: `pnpm --filter @workstation/website exec astro dev stop` ends it. To run one step of the check: `prek run --all-files`, `pnpm -r typecheck`, `pnpm --dir apps/android typecheck`, `pnpm exec vitest run` or `pnpm --filter @workstation/web build`. The check keeps its temporary files in `/tmp`, which is small and has a limit for each user: when several checkouts are tested at once, set `TMPDIR` to a short folder on the disk, as a merge does.

### Tests

[Vitest](https://vitest.dev/) runs every test. [`vitest.config.ts`](../../vitest.config.ts) has one project for each app and package, and `repository` for the root folder. A test lies beside the code it checks, as `name.test.ts`.

| Command                                    | What it runs                                                     |
| ------------------------------------------ | ---------------------------------------------------------------- |
| `pnpm exec vitest run --project web`       | One app or package                                               |
| `pnpm exec vitest run merge`               | The test files with `merge` in their path                        |
| `pnpm exec vitest --project web`           | The same, and again whenever a file is saved                     |

The whole suite runs on GitHub, on every pull request into `main`. This computer is in use meanwhile, so run here what a change can break, not everything:

| When                                                      | What to run                                                                               |
| --------------------------------------------------------- | ----------------------------------------------------------------------------------------- |
| While working                                             | The tests beside the changed code: `pnpm exec vitest run usage/`                          |
| Before a merge                                            | Nothing more here: the pull request's checks have every test but those below              |
| When the fence or the [limits](limits.md) changed | Those that fill memory: `pnpm exec vitest run --config apps/core/vitest.memory.config.ts` |
| When the desktop app changed                              | Those of the packed app: `pnpm exec vitest run --config apps/desktop/e2e/vitest.config.ts` |
| When GitHub cannot be used                                | `mise run check`, or `pnpm exec vitest run --project core-long` for the long ones alone   |

- **The guard.** More than 25 test files, or any of `core-long`, are a heavy run. [`tests/guard.ts`](../../tests/guard.ts) looks at each run before its first test, whoever started it. A small run goes on as it is, with at most four files at once. A heavy one is started again within limits, by itself: at most 5 GB of memory and half of the processors, after whatever else wants them. It stops with one line that says why, and exit code 1, when:
  - another heavy run is going on this computer, in any folder;
  - the computer is busy: in the last minute programs waited 20% of the time for the processor or the disk, or 5% for memory, or the processor stays at 85 °C or more for five seconds, as while Whisper works;
  - the limits cannot be set, as inside Workstation's fence.
- **Past a busy computer.** `WORKSTATION_TESTS_ANYWAY=1` before the command starts a heavy run on a busy computer, still within the limits and one at a time. It is for the owner alone: no agent sets it.
- **Where the guard does nothing.** On GitHub, and on a computer without systemd. It does not see the runs with a configuration of their own (`fills-memory`, the packed desktop app, a real model), nor what Core's tests start in groups of their own, which is small.
- **What GitHub cannot run.** Its log marks each skipped test with `↓`. They are those that an ordinary run skips here too: the ones that fill memory, as Linux ends programs in them, and those of the packed desktop app, which need an invisible desktop. So when the fence, the limits or the desktop app changed, run them here with their own configuration. Those of the packed app also run on GitHub, before each release and on a pull request that changes `apps/desktop`. The fence itself is tested there, after its job has lifted Ubuntu's rules against it, and the job stops when that did not work.
- **`core-long`.** These cut an update, a way back or a restore off at every change it makes to the disk, or make whole versions of the app. In a full run they come after all others. Their files are in `~/.cache/ws-tests`, or in `TMPDIR` when it is set; the rest use `/tmp`, which is in memory.
- **Waiting and starting.** Tests shorten the pauses built into Core: `vitest.config.ts` sets how soon a model is asked again (`WORKSTATION_RETRY_MS`), and a test that waits for Core's next look sets `WORKSTATION_LOOK_MS`. Node keeps the compiled code of the programs that tests start in `~/.cache/ws-tests/node-compile-cache`, which may be deleted at any time.
- **Page tests.** They run in one environment, `web`, which saves loading the same modules for each file. Those that use Vitest's `vi`, to put something in place of a module, a timer or the browser, run apart as `web-apart`: `--project 'web*'` runs both.
- **Tests that fill memory.** They have Linux end a program that takes too much, and Omarchy shows a notice for each, so a run skips them unless asked.

### Needed less often

- `node apps/core/src/cli/in-dev.ts <command>` runs a command where Workstation Dev runs. With `pitchfork list` it says what runs, and with `pitchfork logs core` or `pitchfork logs web` what that printed.
- `node apps/core/src/cli/workstation.ts install` installs Workstation from the newest commit on `main`, or one you name. From then on it has a command of its own, `workstation`, and nothing here runs it. See [The app and its parts](parts.md).
- `workstation help dev` lists what the command has only on a computer where Workstation was installed from its source.
- `apps/desktop` holds the desktop app. How its file is made is in [The app and its parts](parts.md#a-desktop-app). Try it only with a Workstation in a scratch `WORKSTATION_HOME`. The tests in `e2e` need the packed app and an invisible desktop, so a test run skips them. `pnpm exec vitest run --config apps/desktop/e2e/vitest.config.ts` packs the app and runs them.
- `apps/android` holds the [Android app](parts.md#the-android-app). It is a workspace of its own, so that React Native's packages stay out of the others: `pnpm --dir apps/android install`, and `typecheck` likewise. Its APK needs the Android SDK, so GitHub makes it, with each release. A pull request checks only the app's types and tests, so an app that does not build, or its Kotlin, shows first in a release. [Trying it in an emulator](#the-android-app-in-an-emulator) is done by hand.
- `pnpm --filter @workstation/core test:live` checks how agents behave with a real model: the right ability for a request, a card for a choice, a look at a changed screen, and three longer jobs judged by what is there afterwards: a studio that works, work handed to a project, a fact still known later. It shows an estimate of the most it costs and starts only on a yes typed in the terminal. `WORKSTATION_LIVE_MODEL=provider/model` names another model. The same requests are checked without a model in every test run (`apps/core/src/testing/requests.ts`), and the checks of the longer jobs with a scripted agent that does them and one that only says so (`apps/core/live/work.test.ts`).

## Workstation Dev

Two Workstations run side by side, and neither gets in the other's way:

|                | Workstation                            | Workstation Dev                                    |
| -------------- | -------------------------------------- | -------------------------------------------------- |
| What it runs   | The installed app; an update changes it | The code of a checkout, live                       |
| Page           | <http://127.0.0.1:5173>                | <http://dev.localhost:5174>                        |
| Desktop app    | `workstation desktop open`             | `mise run dev:desktop`                             |
| Core           | Port 7431                              | Port 7432                                          |
| Keeps its data | `~/.workstation` and `~/Workstation`   | `~/.workstation-dev`, with `user/Workstation` in it |

- **Live.** A saved file of the page shows at once, without a reload. A saved file of Core starts Dev's Core again, within seconds.
- **Which code.** The folder its commands are run in, also when that is a worktree. There is one Dev, always at the same address: to move it to another folder, run `mise run dev:stop` and start it from there. The amber line at the top of the page names the branch and the folder.
- **Data.** `~/.workstation-dev` can go at any time: `mise run dev:stop`, then delete it. When Go has run in there, first `chmod -R u+w ~/.workstation-dev`, as Go makes what it keeps read-only. Dev answers from the scripted model until you sign in to a provider in it, in the browser or in its app, as in the installed one. That sign-in is Dev's own, and goes with the folder.
- **No sign-in by hand.** The page signs each browser in by itself (`apps/web/dev-server/workstation-dev.ts`). What that opens is in [Safety](safety.md#workstation-dev).
- **As a desktop app.** `mise run dev:desktop` opens Dev's own app, named Workstation Dev and with an amber icon, beside the installed one. It is made from `apps/desktop` in the folder that Dev runs, and made anew when that code changed: run the command again to see a change there. A change of the page shows in it at once, as in a browser. The first time takes about 20 seconds, and Electron's 120 MB if this computer has not got it yet. It needs a Wayland desktop. The command stays until the app is closed, and closing it leaves Core and the page running; `dev:stop` ends all three.
- **Apart in one browser.** Browsers share cookies between all ports of one name, so Dev has a name of its own, and leads there from `127.0.0.1:5174`.
- **What it may change.** Its programs run inside the fence and can write to `~/.workstation-dev` alone: caches and `/tmp` are folders in there. Projects elsewhere are there to read only, so try agents' work on a project whose folder is in `~/.workstation-dev`.
- **No windows.** Dev's Core has no way to the screen, so Open in terminal and Open in editor only say that there. Try them in the installed app, or with a [second Core](#second-cores) started from a terminal.
- **Memory.** About 450 MB, most of it the web dev server. Core and the page may take 3 GB together, and the desktop app, which takes about 440 MB while it is open, 1.5 GB. Inside Dev new work waits for memory, but Linux holds no single studio or agent to a limit ([Limits](limits.md#where-linux-does-not-hold-it)). Core and the page run on when the terminal closes, until they are stopped or the computer restarts.
- **What starts it.** [pitchfork](https://pitchfork.jdx.dev), a process manager from the makers of mise. [`pitchfork.toml`](../../pitchfork.toml) says what the two programs are, that the page needs Core, and when each is ready. The tasks start it through `in-dev.ts`, which puts it inside the fence, so do not run `pitchfork start` by itself: Core then refuses to start.
- **What of it is our own.** `apps/core/src/install/dev`: the fence round Dev, and the desktop app's window with its way to the screen. No process manager knows either.

**Looking at a page.** Open it in a browser, also one an agent drives: Dev signs it in. Athena looks with her `browser` tool, which gives her a picture too, and starts Dev with `admin_dev` when it does not run. Look in light and dark, and at the width of a phone.

## Second Cores

Core keeps its data in `~/.workstation`; `WORKSTATION_HOME`, `WORKSTATION_CORE_PORT` and `WORKSTATION_WEB_PORT` choose another folder and ports, and only one Core runs per data folder. A second Core is almost always Workstation Dev's. For a drill on an empty home, or from inside an agent's fence, where Dev cannot be started, run one in front and end it with Ctrl-C:

```sh
WORKSTATION_HOME=$(mktemp -d) WORKSTATION_SCRIPTED=1 node apps/core/src/main.ts --port 7531
```

It serves the page of the last `pnpm --filter @workstation/web build`, prints a link to sign in with, and answers from the scripted model. Stop a Core you started by its process ID, never by name or pattern. How Core and its protocol work is in [Core and its protocol](core-and-protocol.md).

## Workspace

A single pnpm workspace holds the root, `apps/*`, `packages/*` and `website`, all but `apps/android`. The root is in it for [Changesets](releases.md#notes). Mise pins Node and pnpm. Versions shared by more than one package go in the `catalog` of [`pnpm-workspace.yaml`](../../pnpm-workspace.yaml). Node packages extend [`tsconfig.base.json`](../../tsconfig.base.json) and run their TypeScript directly with Node's type stripping.

Where each kind of code goes, and the limits that the tests check on file size and imports, are in the [code map](code-map.md).

## Web UI

Build every control in `apps/web` from the shadcn/ui components in `packages/ui/src/ui` (imported from `@workstation/ui`). When a control is missing there, add it with the official CLI from `apps/web`, for example `pnpm dlx shadcn@latest add select`, before reaching for a native element or a hand-made one. A native element stays only where shadcn/ui has nothing like it, such as the colour well and the hidden file input in the theme editor.

For the chat, follow shadcn/ui's [AI Elements](https://ui.shadcn.com/docs/ai-elements) patterns, which are built from the same components (Message, Bubble, Trace, Code Block, Input Group). They have no package of their own: add the components each pattern's page names with the same CLI.

When no component fits, as with a panel or a card, style it only with the theme's Tailwind variables (`bg-background`, `bg-muted`, `text-muted-foreground`, `bg-primary`, `text-destructive`, the `sidebar-*` set and the like). Do not use a fixed colour such as `bg-white` or `text-emerald-500`, because only the variables follow the user's theme.

Borders belong only to the big boxes that hold a chat, a page or a studio. Inside them, group things with spacing, soft fills and the hover and selected fills. Give every area a heading and a plain sentence that says what it is for.

## Shared components and the gallery

Components built on the shadcn/ui primitives that more than one place uses (IconButton, Folders, the settings rows and the like) live in `packages/ui/src/components`, and the primitives in `packages/ui/src/ui`. Import them by the package name, `import { Folders } from "@workstation/ui"`: the package's `exports` map is its public surface (`.` for the components and primitives, `./styles.css` for the Tailwind sources, `./theme.css` for the theme, `./error-boundary` for that one component, `./sources` for the gallery's Code tab), and nothing reaches into its files by path. A consumer's CSS does `@import "@workstation/ui/styles.css";` instead of a relative `@source`. Apps and packages talk to each other only through package names resolved by the pnpm workspace (`workspace:*`), never by relative path. `@workstation/ui` is agnostic to this project: it imports only itself, its own npm dependencies and Node, never `@workstation/protocol`, Core or the app (`packages/ui/src/independence.test.ts` fails if it does). A component that knows about the app (Core's API types, the chat, the folder chooser that asks Core) stays in `apps/web/src/components` and hands its data to the generic component through props; `AppFolders` is `Folders` with the app's chooser plugged in. Folders are listed, added (chooser, dropped or pasted path), switched and removed through one component, `Folders` (pages use `AppFolders`), which has no heading or fold; a page puts it in a folding `Section` and adds refresh or restore there. Do not write a second one. A wrapper that only adds a class name to a primitive does not belong in the package.

"Show the component gallery" in the command palette (or `#/gallery`) opens the gallery (`apps/web/src/features/window/gallery`): every shared component with an example, a resizable preview and its source. To add one, write its example in `examples.tsx` and add one entry to `registry.tsx`.

## Checks by file type

### JavaScript and TypeScript

Run `biome check <paths>` for lint and formatting, and `pnpm -r typecheck` for types.

### Markdown

Run `rumdl check README.md docs` to lint the README and documentation.

### TOML

Run `tombi lint <paths>` to check TOML. Use `tombi format <paths>` to apply formatting.

### JSON and JSONC

Run `biome check <paths>` for lint and formatting checks. Use `biome format --write <paths>` to apply formatting.

### YAML

Run `prek run check-yaml --files <paths>` to validate YAML syntax.

### Shell scripts

Run `shellcheck scripts/*.sh` to lint the Bash scripts, and `mise x actionlint@latest -- actionlint` to check the workflows and the shell in them.

## Hooks and CI

- [`prek.toml`](../../prek.toml) defines the hook suite, including file hygiene, private-key detection, a search for secrets and [private data](#private-data) with gitleaks, and syntax checks. Type-checking and tests are not git hooks: run them with `mise run check`. Prek manages Commitizen in an isolated environment to enforce Conventional Commits.
- A commit that changes what agents, studios or programs may do ends with a line that says so in plain words, among its trailers: `Allows: A studio can play sound. That includes recording from the microphone.` Say what it opens also where that was not the aim, or `Allows: nothing new`. The card that asks for an update shows these lines first. It also names each commit without one that touches what holds agents (`HOLDS`, `computer/worktrees/finished.ts`).
- Run `prek run --all-files` to check tracked files. Use `prek run --files <paths>` to include untracked files. Some hooks fix whitespace or line endings. Review any edits and rerun the checks.
- GitHub Actions runs the same all-files check with the official prek action on pull requests and pushes to `main`. On pull requests it also checks the types and the version, and runs [every test](#tests) in four jobs side by side of about two minutes each ([`ci.yml`](../../.github/workflows/ci.yml)).
- A push to `main` that changes `CHANGELOG.md` also releases the version that the packages say, with its part of that file: [Releases and versions](releases.md). A change that someone would notice brings a [note](releases.md#notes) in the same commit, and `node apps/core/src/cli/raise-version.ts` turns the notes into a version before the merge. An `Allows:` line is for the card and is not in the changelog, so a note says it too.

### Private data

The repository is public, so gitleaks also looks for private data: addresses of a home network or of Tailscale, IPv6 and hardware addresses, names in Tailscale, home folders and email addresses. [`.gitleaks.toml`](../../.gitleaks.toml) has the rules, and the made-up values that tests and pages may use. It looks at three moments, and stops what it is at:

- A commit: what is staged.
- Its message.
- A push: every commit that GitHub does not have yet, one by one. This finds also what a later commit took out again, and what was committed past the hooks.

When it stops you, put an allowed made-up value in the place of the real one. If only a push finds it, a commit on top does not help, because the history keeps the value: ask Rajesh before you change commits. A new made-up value may be added to the file, a real one never. It cannot know the bare name of a device, a network or a person.

## The Android app on a phone

With `WORKSTATION_DEV=1`, for `expo prebuild` and for Gradle alike, the app is Workstation Dev: another name, id and scheme, so that it stands beside the released app with data of its own. It connects to Workstation Dev on the computer. The build needs the Android SDK, Java 17 and up to 5 GB of memory; then `adb install` puts `app-release.apk` on a phone with USB debugging. Studios do not open in it, as the Core of Workstation Dev serves no page.

```bash
cd apps/android
export WORKSTATION_DEV=1
pnpm exec expo prebuild --platform android --no-install
(cd android && ./gradlew assembleRelease --max-workers=2 -PreactNativeArchitectures=arm64-v8a)
```

## The Android app in an emulator

No workflow does this. `apps/android/e2e` has a trial of the app against a scripted Core of its own: connecting by a link, a wrong key, a studio, and both networks. It needs the Android SDK with a running emulator, Java and [Maestro](https://docs.maestro.dev), and port 7431 free, which the installed Workstation has. The APK is one for the emulator's processor that may talk to the Core beside it:

```bash
pnpm --filter @workstation/web build
cd apps/android
WORKSTATION_TRY=1 pnpm exec expo prebuild --platform android --no-install
(cd android && ./gradlew assembleRelease -PreactNativeArchitectures=x86_64)
e2e/run.sh android/app/build/outputs/apk/release/app-release.apk tried
```

The pictures are in `tried`, and `failed.log` too when it fails. Never publish this APK: `WORKSTATION_TRY` lets it go without encryption.

## The website

The [website](../../website) is for the people who use Workstation, and is published at <https://workstation.hyperoot.dev>. Its documentation is the folder `docs`, but for `docs/designs`: [how it is arranged](../README.md), and how to add a page, and what it has for agents. When a change of the app makes a page wrong, change the page in the same commit.

[`website.yml`](../../.github/workflows/website.yml) builds it with [Astro's own action](https://docs.astro.build/en/guides/deploy/github/) and publishes it on GitHub Pages. In the repository's settings, Pages has the source GitHub Actions and the address. It runs when `main` gets a change of `docs` (but for `docs/designs`), `website`, the workflow itself, or [`scripts/install.sh`](../../scripts/install.sh), which the site serves at `/install.sh`.

Two of its files belong to the Android app. `/connect` is where the QR code leads on a phone without it: what comes after the `#` stays in the browser. `public/.well-known/assetlinks.json` tells Android which app may open that link, by the key the app is signed with, so a new key means a new line there.

A change of only `website/package.json` or `pnpm-lock.yaml` does not publish it, as every new version changes the first. When a package of the website is upgraded, start the workflow by hand: **Actions, Website, Run workflow**. A pull request does not build the website, so build it here when you changed it: `pnpm --filter @workstation/website build`. If a build fails after the merge, the site stays as it was.

## Documentation

[How the documentation is arranged](../README.md) says which folder a page belongs in. All folders but `docs/designs` say how Workstation works now: change the page in the same commit as the code it describes, for the people who use it and for those who build it, and delete what no longer holds. They are public, so no names of people, dates of decisions or plans go there. Plans and reasons worth keeping go to `docs/designs`, and the git history has the rest. Where code goes and the rules its structure keeps are in the [code map](code-map.md).

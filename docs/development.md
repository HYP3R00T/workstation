# Development

Run commands from the repository root with mise activated. Mise resolves the tool versions recorded in [`mise.lock`](../mise.lock).

For how agents develop Workstation, see [Working on Workstation from inside Workstation](../AGENTS.md#working-on-workstation-from-inside-workstation).

## Setup

1. Install Git and [mise](https://mise.jdx.dev/).

2. Activate mise with `eval "$(mise activate bash)"` in Bash or `eval "$(mise activate zsh)"` in Zsh.

3. Review [`mise.toml`](../mise.toml), then install the tools and Git hooks.

    ```sh
    mise trust mise.toml
    mise install
    prek install
    pnpm install
    ```

The Bash shell-entry hook also registers missing Git hooks when mise is activated.

## Tasks

| Command                | What it does                                                                                          |
| ---------------------- | ----------------------------------------------------------------------------------------------------- |
| `mise run dev:core`    | Starts Core of [Workstation Dev](#workstation-dev) alone                                              |
| `mise run dev:web`     | Starts its page, and Core when it does not run                                                        |
| `mise run dev:desktop` | Opens its desktop app, and starts Core and the page when they do not run: the app shows the live page |
| `mise run dev:stop`    | Stops all of Workstation Dev, and nothing of the installed one                                        |
| `mise run check`       | Runs every prek hook, the type check, the tests and the build, one after another                      |

These five are all there is in [`mise.toml`](../mise.toml). To run one step of the check: `prek run --all-files`, `pnpm -r typecheck`, `pnpm exec vitest run` or `pnpm --filter @workstation/web build`. The check keeps its temporary files in `/tmp`, which is small and has a limit for each user: when several checkouts are tested at once, set `TMPDIR` to a short folder on the disk, as a merge does.

### Tests

[Vitest](https://vitest.dev/) runs every test. [`vitest.config.ts`](../vitest.config.ts) has one project for each app and package, and `repository` for `scripts/` and the root folder. A test lies beside the code it checks, as `name.test.ts`.

| Command                                    | What it runs                                                     |
| ------------------------------------------ | ---------------------------------------------------------------- |
| `pnpm exec vitest run`                     | Every test, once                                                 |
| `pnpm exec vitest run --project web`       | One app or package                                               |
| `pnpm exec vitest run merge`               | The test files with `merge` in their path                        |
| `pnpm exec vitest --project web`           | The same, and again whenever a file is saved                     |

Half as many test files run at once as the computer has processors, because Core's start programs of their own. `--maxWorkers=2` lowers it.

### Needed less often

- `node scripts/dev.ts reset` deletes all that Workstation Dev keeps and starts again what ran of it. `node scripts/dev.ts status` says what runs, and from which folder.
- `node apps/core/src/cli/workstation.ts install` installs Workstation from the newest commit on `main`, or one you name. From then on it has a command of its own, `workstation`, and nothing here runs it. See [The app and its parts](designs/parts.md).
- `workstation help dev` lists what the command has only on a computer where Workstation was installed from its source.
- `workstation try <branch>` runs a branch as the installed app until you keep it or go back. See [Trying a version](designs/data-and-settings.md#trying-a-version).
- `apps/desktop` holds the desktop app. How its file is made is in [The app and its parts](designs/parts.md#a-desktop-app). Try it only with a Workstation in a scratch `WORKSTATION_HOME`. Its safety tests (`src/fence.test.ts`, `src/preview.test.ts`) need the packed app and an invisible desktop, so a test run skips them. `pnpm exec vitest run --config apps/desktop/vitest.packed.config.ts` packs the app and runs them.
- `node scripts/pi.ts news` lists what is new in pi since the version Workstation runs. See [Upgrading pi](pi-upgrades.md).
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
- **Which code.** The folder its commands are run in, or `node scripts/dev.ts web --tree <checkout>` for another one, such as a worktree. There is one Dev, always at the same address: starting it from elsewhere moves it there. The amber line at the top of the page names the branch and the folder.
- **Data.** `~/.workstation-dev` can go at any time, with `node scripts/dev.ts reset`, or by hand after `mise run dev:stop`. Dev answers from the scripted model until you sign in to a provider in it, in the browser or in its app, as in the installed one. That sign-in is Dev's own, and a reset forgets it.
- **No sign-in by hand.** The page signs each browser in by itself (`apps/web/dev.ts`). What that opens is in [Safety](designs/safety.md#workstation-dev).
- **As a desktop app.** `mise run dev:desktop` opens Dev's own app, named Workstation Dev and with an amber icon, beside the installed one. It is made from `apps/desktop` in the folder that Dev runs, and made anew when that code changed: run the command again to see a change there. A change of the page shows in it at once, as in a browser. The first time takes about 20 seconds, and Electron's 120 MB if this computer has not got it yet. It needs a Wayland desktop. Closing it leaves Dev running; `dev:stop` closes both.
- **Apart in one browser.** Browsers share cookies between all ports of one name, so Dev has a name of its own, and leads there from `127.0.0.1:5174`.
- **What it may change.** Its programs run inside the fence and can write to `~/.workstation-dev` alone: caches and `/tmp` are folders in there. Projects elsewhere are there to read only, so try agents' work on a project whose folder is in `~/.workstation-dev`.
- **Memory.** About 450 MB, most of it the web dev server. Each of the two programs is ended at 1.5 GB. It runs until it is stopped or the computer restarts. The desktop app takes about 440 MB more while it is open, with the same limit. Logs are `core.log`, `web.log` and `desktop.log` in its folder.
- **Trying these scripts themselves** beside the Dev in use: `WORKSTATION_HOME=<folder>/ws WORKSTATION_DEV_PORTS=7532,5274 node scripts/dev.ts web` keeps its data in `<folder>/ws-dev`. The folder must not be in `/tmp` or `~/.cache`, where Dev has folders of its own.

To try a change on real conversations, use a [preview](designs/parts.md#previews) instead.

## Second Cores

Core keeps its data in `~/.workstation`; `WORKSTATION_HOME`, `WORKSTATION_CORE_PORT` and `WORKSTATION_WEB_PORT` choose another folder and ports, and only one Core runs per data folder. To run a second Core beside the live one, use `node scripts/preview.ts start`: on a quiet copy of the owner's data, or with `--empty` on an empty home and the scripted stub model, for drills. Stop it only with `node scripts/preview.ts stop` (with the same `--empty`), which stops the Core it started by its recorded PID; never stop a Core by name or pattern. Such a copy runs no schedules, backups or studio timers, and ends after half an hour without use. To try a change beside the Workstation you use, on your own conversations, run `workstation preview <folder>`; see [Previews](designs/parts.md#previews). How Core and its protocol work is in [Core and its protocol](designs/core-and-protocol.md).

## Preview screenshots

With a managed preview already running, capture a signed-in Workstation page without using your regular browser:

```sh
node scripts/preview.ts screenshot --route '/#/gallery' --width 390 --height 844 --theme dark --out /tmp/gallery-dark.png
```

This requires Chromium or Chrome on `PATH`. It opens only the managed preview for the selected machine home (`--home` or `WORKSTATION_HOME`): the loopback port from that preview's `core/preview.json`, never the live Core port, signed in with the preview's own owner token. The route defaults to `/`; other pages use Workstation's `/#/...` addresses. The viewport defaults to 1440 × 900 in light mode. Use a new `.png` path, open it to check what actually rendered, and stop the preview when you are done with it. Screenshots may show data from the preview snapshot; keep them private unless you have permission to share them.

## Workspace

A single pnpm workspace holds `apps/*` and `packages/*`. Mise pins Node and pnpm. Versions shared by more than one package go in the `catalog` of [`pnpm-workspace.yaml`](../pnpm-workspace.yaml). Node packages extend [`tsconfig.base.json`](../tsconfig.base.json) and run their TypeScript directly with Node's type stripping.

Where each kind of code goes, and the limits that the tests check on file size and imports, are in the [code map](designs/code-map.md).

## Web UI

Build every control in `apps/web` from the shadcn/ui components in `packages/ui/src/ui` (imported as `@workstation/ui/ui/button.tsx`). When a control is missing there, add it with the official CLI from `apps/web`, for example `pnpm dlx shadcn@latest add select`, before reaching for a native element or a hand-made one. A native element stays only where shadcn/ui has nothing like it, such as the colour well and the hidden file input in the theme editor.

For the chat, follow shadcn/ui's [AI Elements](https://ui.shadcn.com/docs/ai-elements) patterns, which are built from the same components (Message, Bubble, Trace, Code Block, Input Group). They have no package of their own: add the components each pattern's page names with the same CLI.

When no component fits, as with a panel or a card, style it only with the theme's Tailwind variables (`bg-background`, `bg-muted`, `text-muted-foreground`, `bg-primary`, `text-destructive`, the `sidebar-*` set and the like). Do not use a fixed colour such as `bg-white` or `text-emerald-500`, because only the variables follow the user's theme.

Borders belong only to the two big boxes, the primary sidebar and the main area. Inside them, group things with spacing, soft fills and the hover and selected fills. Give every area a heading and a plain sentence that says what it is for.

## Shared components and the gallery

Components built on the shadcn/ui primitives that more than one place uses (IconButton, Folders, the settings rows and the like) live in `packages/ui/src/components`, and the primitives in `packages/ui/src/ui`. Import them by the package name, `import { Folders } from "@workstation/ui"`: the package's `exports` map is its public surface (`.` for the components and primitives, `./styles.css` for the Tailwind sources, `./sources` for the gallery's Code tab), and nothing reaches into its files by path. A consumer's CSS does `@import "@workstation/ui/styles.css";` instead of a relative `@source`. Apps and packages talk to each other only through package names resolved by the pnpm workspace (`workspace:*`), never by relative path. `@workstation/ui` is agnostic to this project: it imports only itself, its own npm dependencies and Node, never `@workstation/protocol`, Core or the app (`packages/ui/src/independence.test.ts` fails if it does). A component that knows about the app (Core's API types, the chat, the folder chooser that asks Core) stays in `apps/web/src/components` and hands its data to the generic component through props; `AppFolders` is `Folders` with the app's chooser plugged in. Folders are listed, added (chooser, dropped or pasted path), switched and removed through one component, `Folders` (pages use `AppFolders`), which has no heading or fold; a page puts it in a folding `Section` and adds refresh or restore there. Do not write a second one. A wrapper that only adds a class name to a primitive does not belong in the package.

"Show the component gallery" in the command palette (or `#/gallery`) opens the gallery (`apps/web/src/features/gallery`): every shared component with an example, a resizable preview and its source. To add one, write its example in `examples.tsx` and add one entry to `registry.tsx`.

Larger parts made for studios are in `packages/parts`, one file for each at the top of its `src`, imported by path (`@workstation/parts/board`) so that each loads only where it is used. A new one also goes into `PARTS` in `apps/core/src/studios/build.ts` and in `apps/web/src/frame/main.tsx` (a test compares them), and gets an example in the gallery's `parts.tsx`.

### Publishing `@workstation/ui` later

Today the package is private and its `exports` point at TypeScript source, which the workspace's Vite and TypeScript read directly. To publish it: add a build (for example `tsdown` or `tsc` to `dist/` with `.d.ts` files and compiled CSS), point `exports` at `dist` (keep `./styles.css`, with its `@source` pointing at the shipped files or the CSS precompiled), drop `private`, give it a real version, and list `react` and `react-dom` as peers (already done). A consumer installs the package plus Tailwind, imports `@workstation/ui/styles.css` after `@import "tailwindcss"`, and defines the shadcn theme tokens. `./sources` is Vite-only and is not part of the published surface. `@workstation/protocol` follows the same steps, with `zod` as its only dependency.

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

Run `shellcheck install.sh scripts/*.sh` to lint the Bash scripts.

## Hooks and CI

- [`prek.toml`](../prek.toml) defines the hook suite, including file hygiene, private-key detection, secret scanning with gitleaks, and syntax checks. Type-checking and tests are not git hooks: run them with `mise run check`. Prek manages Commitizen in an isolated environment to enforce Conventional Commits.
- A commit that changes what agents, studios or programs may do ends with a line that says so in plain words, among its trailers: `Allows: A studio can play sound. That includes recording from the microphone.` Say what it opens also where that was not the aim, or `Allows: nothing new`. The card that asks for an update shows these lines first. It also names each commit without one that touches what holds agents (`HOLDS`, `worktrees/finished.ts`).
- Run `prek run --all-files` to check tracked files. Use `prek run --files <paths>` to include untracked files. Some hooks fix whitespace or line endings. Review any edits and rerun the checks.
- GitHub Actions runs the same all-files check with the official prek action on pull requests and pushes to `main`.
- A push to `main` also makes a release, whose version and notes come from the commits: [Releases and updates](designs/releases.md). So write the subject of a `feat` or `fix` for the person who uses Workstation. `node scripts/release.ts plan` shows what the next one would say.

## Documentation

The pages in the [design index](designs/SITEMAP.md) say how Workstation works now. Change the page in the same commit as the code it describes, and delete what no longer holds. Keep plans, research and records of discussion out of the repository: the git history has what was. Where code goes and the rules its structure keeps are in the [code map](designs/code-map.md).

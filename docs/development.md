# Development

Run commands from the repository root with mise activated. Mise resolves the tool versions recorded in [`mise.lock`](../mise.lock).

## Setup

1. Install Git and [mise](https://mise.jdx.dev/).

2. Activate mise with `eval "$(mise activate bash)"` in Bash or `eval "$(mise activate zsh)"` in Zsh.

3. Review [`mise.toml`](../mise.toml), then install the tools and Git hooks.

    ```sh
    mise trust mise.toml
    mise install
    prek install
    mise run install
    ```

The Bash shell-entry hook also registers missing Git hooks when mise is activated.

## Tasks

Mise tasks are the front door. Run `mise tasks` to list them.

- `mise run install` installs the pnpm workspace dependencies.
- `mise run server` starts Core and the web UI together, with each line labelled `[core]` or `[web]`. Ctrl+C stops both. Core prints a one-time login link: open it to sign in.
- `mise run server:core` starts Core alone, at <http://127.0.0.1:7431>, and restarts it when a file changes.
- `mise run server:web` starts the web UI dev server alone, at <http://127.0.0.1:5173>. It passes `/api` and `/login` to Core.
- `mise run start` builds the web UI, then runs Core serving it at <http://127.0.0.1:7431>.
- `mise run login` prints a fresh login link for the running Core.
- `mise run check` runs every prek hook, type-checks, tests and builds.
- `mise run typecheck`, `mise run test`, `mise run lint` and `mise run build` run one step each.

Core keeps its data in `~/.workstation`. Set `WORKSTATION_HOME` to use another folder, and `WORKSTATION_CORE_PORT` and `WORKSTATION_WEB_PORT` to use other ports, for example to run a second copy beside the first. Only one Core runs per data folder. How Core, its protocol and the chat page work is in [First slice](discovery/first-slice-protocol.md).

## Workspace

A single pnpm workspace holds `apps/*`, `packages/*` and `studios/*`. Mise pins Node and pnpm. Versions shared by more than one package go in the `catalog` of [`pnpm-workspace.yaml`](../pnpm-workspace.yaml). Node packages extend [`tsconfig.base.json`](../tsconfig.base.json) and run their TypeScript directly with Node's type stripping.

## Web UI

Build every control in `apps/web` from the shadcn/ui components in `apps/web/src/components/ui`. When a control is missing there, add it with the official CLI from `apps/web`, for example `pnpm dlx shadcn@latest add select`, before reaching for a native element or a hand-made one. A native element stays only where shadcn/ui has nothing like it, such as the colour well and the hidden file input in the theme editor.

For the chat, follow shadcn/ui's [AI Elements](https://ui.shadcn.com/docs/ai-elements) patterns, which are built from the same components (Message, Bubble, Trace, Code Block, Input Group). They have no package of their own: add the components each pattern's page names with the same CLI.

When no component fits, as with a panel or a card, style it only with the theme's Tailwind variables (`bg-background`, `bg-muted`, `text-muted-foreground`, `bg-primary`, `text-destructive`, the `sidebar-*` set and the like). Do not use a fixed colour such as `bg-white` or `text-emerald-500`, because only the variables follow the user's theme.

Borders belong only to the two big boxes, the primary sidebar and the main area. Inside them, group things with spacing, soft fills and the hover and selected fills. Give every area a heading and a plain sentence that says what it is for.

## Checks by file type

### JavaScript and TypeScript

Run `biome check <paths>` for lint and formatting, and `mise run typecheck` for types.

### Markdown

Run `rumdl check README.md docs` to lint the README and documentation.

### TOML

Run `tombi lint <paths>` to check TOML. Use `tombi format <paths>` to apply formatting.

### JSON and JSONC

Run `biome check <paths>` for lint and formatting checks. Use `biome format --write <paths>` to apply formatting.

### YAML

Run `prek run check-yaml --files <paths>` to validate YAML syntax.

### Shell scripts

Run `shellcheck scripts/*.sh` to lint the Bash scripts.

## Hooks and CI

- [`prek.toml`](../prek.toml) defines the hook suite, including file hygiene, private-key detection, secret scanning with gitleaks, and syntax checks. Type-checking and tests are not git hooks: run them with `mise run check`. Prek manages Commitizen in an isolated environment to enforce Conventional Commits.
- Run `prek run --all-files` to check tracked files. Use `prek run --files <paths>` to include untracked files. Some hooks fix whitespace or line endings. Review any edits and rerun the checks.
- GitHub Actions runs the same all-files check with the official prek action on pull requests and pushes to `main`.

## Documentation

Add design documents under `docs/designs/` and link them from the [design index](designs/SITEMAP.md).

# Tooling map

A proposal, written before anything is installed. For each purpose it names one recommended tool, why, what it replaces, and whether it is needed now. Nothing here is decided until the owner agrees. Research date: 2026-12-10.

Already decided and not reopened here: Biome for all JavaScript and TypeScript lint and format, `rustfmt` and `clippy` for Rust, pnpm workspace, Tauri v2 with Vite, React and Tailwind v4, and prek, commitizen, rumdl, tombi, shellcheck and mise as they are in the repo today (see [`mise.toml`](../../mise.toml) and [`prek.toml`](../../prek.toml)).

Verdicts:

- **Day one**: set up together with the first code.
- **Add when X**: skip now, add when X happens.
- **Skip**: not needed for this project as it is planned.

## Short answer to "do we need Turbo or Nx?"

No, not on day one. The JavaScript side is about four packages (`core`, `cli`, `desktop`, `protocol`), Rust is built by Tauri and Cargo caches its own work, and CI will be small. Plain `pnpm -r` scripts, driven through `mise` tasks, are enough. Add Turborepo when builds or CI become slow enough to annoy (see [Task running](#task-running-and-orchestration)). Skip Nx.

## Summary

| Purpose                               | Recommended                                       | Verdict                              |
| ------------------------------------- | ------------------------------------------------- | ------------------------------------ |
| Task running across the repo          | `mise` tasks calling `pnpm -r` and `cargo`        | Day one                              |
| Monorepo task cache (Turborepo, Nx)   | Turborepo, only if needed                         | Add when CI or builds are slow       |
| Shared dependency versions            | pnpm catalogs                                     | Day one                              |
| Node, pnpm and Rust version pinning   | `mise` (Node, pnpm), `rust-toolchain.toml` (Rust) | Day one                              |
| TypeScript config sharing             | One `tsconfig.base.json`, no project references   | Day one                              |
| Type-checking                         | `tsc --noEmit` per package, `cargo check`         | Day one                              |
| Unit and integration tests            | Vitest, `cargo test`                              | Day one                              |
| Durable recovery tests                | Vitest plus a small kill-and-restart helper       | Added 2026-12-10 with `node --test`  |
| Desktop end-to-end tests              | WebdriverIO `@wdio/tauri-service`                 | Add when the first user flow works   |
| Git hooks                             | prek (existing), plus Rust and typecheck hooks    | Day one                              |
| Commit rules                          | commitizen (existing)                             | Already in place                     |
| Versioning, changelog, release        | `cz bump`; no changesets                          | Add when the first release is cut    |
| CI                                    | GitHub Actions, three jobs                        | Day one                              |
| Dependency updates                    | Dependabot (existing), extended                   | Day one                              |
| Dependency, licence and secret checks | pnpm 11+ defaults, `cargo-deny`, GitHub scanning  | Day one, in steps                    |
| Protocol schemas                      | One TypeScript schema library in `protocol`       | Day one                              |
| Rust types for the protocol           | None, Rust forwards frames                        | Add when Rust must read messages     |
| Logging                               | `pino` in core, `tauri-plugin-log` in Rust        | Day one, minimal                     |
| Dev loop (watch, run together, env)   | `node --watch`, `tauri dev`, `mise run dev`       | Day one                              |
| Bundling core                         | `tsdown` (or esbuild)                             | Add when the first installable build |
| Packaging and daemon                  | Tauri bundler, systemd user unit                  | Add when the first installable build |
| Docs checks                           | SITEMAP check hook, `lychee`                      | SITEMAP day one, lychee later        |
| Editor setup                          | existing `.editorconfig`, new `.vscode`           | Day one                              |

## Task running and orchestration

**Recommended:** `mise` tasks as the single front door (`mise run check`, `mise run dev`, `mise run test`). Each task calls `pnpm -r ...` for JavaScript and `cargo ...` for Rust.

**Why:**

- `mise` is already in the repo, already pins tools, and already loads `.env`. Its tasks run in parallel, support `depends`, and can skip work when `sources` and `outputs` are unchanged. That skip feature is not marked experimental.
- `pnpm -r run <script>` runs a script in every package in dependency order. `--filter` limits it, and `--filter "...[origin/main]"` selects only changed packages.
- Cargo is not a pnpm concern. A task runner that can call both is the missing piece, and `mise` is already that.

**Turborepo or Nx?** Both add task scheduling, caching and "affected only" runs. Nx's own comparison page says Turborepo "covers the basics" and that Nx adds code generation, plugins, release management and hosted CI features. It also says Nx has only a community plugin for Cargo, and Turborepo has no native understanding of non-JavaScript projects. That page is written by Nx, so treat it as a biased source, but nothing in it argues for either tool at four packages.

- **Turborepo**: add when `pnpm -r` builds or tests are slow enough that caching would matter, roughly when CI passes ten minutes or the package count passes eight to ten. It fits on top of pnpm without changing the layout. Not researched in depth here, so check its current version and Rust handling at that time.
- **Nx**: skip. It brings its own project model and config, which is more than a four-package repo needs.

**mise monorepo mode** (`monorepo_root`, `config_roots`, `//path:task`): skip. A root `mise.toml` with tasks is enough. The docs also say its automatic discovery mode is deprecated, and the project graph feature is experimental.

**just:** skip. It would duplicate `mise` tasks.

**Replaces:** nothing yet. It prevents a `Makefile` or a pile of root `package.json` scripts from appearing.

**Verdict:** Day one for `mise` tasks. Turborepo: add when CI or builds are slow. Nx: skip.

## Shared dependency versions: pnpm catalogs

**Recommended:** A `catalog:` section in `pnpm-workspace.yaml` for versions shared by more than one package (`typescript`, `vitest`, `@types/node`, the schema library, `react` if `desktop` and a studio UI both use it).

**Why:** One place to bump a shared version. Dependabot supports pnpm catalogs (generally available since February 2025). Costs almost nothing now and is awkward to retrofit.

**Replaces:** `syncpack` and similar version-alignment tools.

**Verdict:** Day one.

**pnpm settings to know:** pnpm 11 moved settings out of `.npmrc` and the `pnpm` field of `package.json` into `pnpm-workspace.yaml`, and made these the defaults: `minimumReleaseAge` of one day, `blockExoticSubdeps`, `strictDepBuilds`, and build scripts only through `allowBuilds`. It requires Node 22 or newer. The pnpm docs now carry a 12.x tag, so check the pnpm 12 release notes before the first install; this map was checked against the 11 notes.

## Version pinning

**Recommended:**

- **Node and pnpm**: pin in `mise.toml` (the lockfile is already enabled), plus `engines.node` in the root `package.json` as a guard for people not using `mise`.
- **Rust**: a `rust-toolchain.toml` (channel, `clippy`, `rustfmt`), with `mise` told to read it (`mise settings add idiomatic_version_file_enable_tools rust`). That way `rust-analyzer`, `cargo` and the Tauri GitHub action all agree without going through `mise`.
- **Node version to pick**: Node 26, which became the long-term-support line in October 2026. Node now has one release a year, in April, and every release becomes long-term support in October, so Node 27 is the next one (October 2027). Pi Durable's SQLite storage uses `node:sqlite`, and its examples run with Node's built-in type stripping, so a recent Node is required. Its README gives no minimum version, so confirm on the first run.

**Replaces:** Volta, `.nvmrc`, `nvm`, `corepack`.

**Skip:** Volta (a second version manager next to `mise`), `.nvmrc` (redundant with `mise.toml`).

**Verdict:** Day one.

## TypeScript config sharing

**Recommended:** A root `tsconfig.base.json` with the strict options, and one small `tsconfig.json` per package that `extends` it. No project references yet.

**Why:**

- References add a build step (`tsc --build`) and emit settings that are only worth it when type-checking gets slow.
- `packages/protocol` can be consumed as TypeScript source. Pi's own examples run Node with a `source` export condition and Node's built-in type stripping, and Vite also reads `.ts` directly. That removes a build step for the one shared package.
- With type stripping, set `erasableSyntaxOnly` so `enum`, `namespace` and constructor parameter properties are rejected by the compiler instead of failing at runtime, and use `.ts` extensions in relative imports.

**Flag, TypeScript 7:** TypeScript 7.0 (July 2026) is the native Go compiler and ships as the normal `typescript` package with `tsc`. It is much faster but has no programmatic API yet (expected in 7.1). Its defaults changed: `strict` is on, `types` defaults to empty (so list `"types": ["node"]` yourself), `baseUrl` and the old `node10` module resolution are removed. Tools that call the TypeScript API, such as typescript-eslint, still need 6.0; we do not use typescript-eslint, since Biome lints. Whether `tsdown` declaration output and any editor plugin work on 7 was not verified.

**Replaces:** Per-package copy-pasted compiler options.

**Verdict:** Day one. Project references: add when type-checking is slow.

## Type-checking

**Recommended:** `tsc --noEmit` in each JavaScript package, run through `pnpm -r typecheck`. For Rust, `cargo check` (and `clippy` already covers it in CI).

**Why:** Biome lints and formats but does not do full type-checking. Its type-aware rules (such as `noFloatingPromises`) work from Biome's own analysis and are still being refined in 2.6.x, so they are an addition and do not replace `tsc`. Vite and Vitest strip types without checking them.

**Verdict:** Day one.

## Unit and integration tests

**Recommended:** Vitest for all JavaScript and TypeScript, `cargo test` for Rust.

**Why:** Vitest 5 (September 2026) needs Node 22.12 or newer and Vite 6.4 or newer, runs TypeScript directly, and shares the Vite config with the desktop UI. Pi Durable's own testing helpers are written for Vitest or Jest runners. Note that Vitest 5 changed some defaults (`clearMocks` is now on, unawaited `resolves` and `rejects` assertions fail).

**Layout:** One Vitest config per package, with a root Vitest "projects" setup so `pnpm test` runs everything. React component tests (when needed): Vitest with Testing Library and a DOM environment, or Vitest browser mode.

**Rust extras:** `cargo-nextest` is faster and nicer, but optional. Add when `cargo test` is slow or flaky.

**Verdict:** Day one for both. Component tests: add when the UI has logic worth testing.

## Testing Durable recovery (kill and restart)

**What Pi Durable gives us** (from its README, read 2026-12-05): `MemoryStorage`, SQLite and JSONL storage, a `setTimer` and `now` option for a fake clock, `registerStorageConformance()` for custom storage, and `resume()` after reopening the same storage. It has no crash-simulation helper.

**Recommended:** Write a small helper in `apps/core` tests that starts the harness in a child process against a SQLite file in a temp directory, kills it with `SIGKILL` at a chosen point (for example right after a tool call), starts a second process on the same file, and asserts the run resumes without repeating the side effect. Use `MemoryStorage` and the fake clock for fast logic tests that do not need a real crash.

**Flags:** Durable allows one writer process per storage, so confirm the lock is released when a process is killed. Durable is labelled experimental and has had breaking changes, so these tests are also how we notice upgrades that break recovery.

**Verdict:** Add when core runs a real agent through Durable. Write the first one with the first run.

**Update 2026-12-10:** the first slice added it as `apps/core/src/recovery.test.ts`, with Node's test runner rather than Vitest, which was not needed yet. The lock is released on `SIGKILL`: see [First slice](first-slice-protocol.md).

## End-to-end tests of the desktop app

**Recommended:** WebdriverIO with `@wdio/tauri-service`, which the Tauri docs list as the recommended route. On Linux it drives `tauri-driver` (and so WebKitWebDriver, a separate system package); the service also has an embedded driver that needs a plugin in the app. In CI it needs a virtual display.

**Why not Playwright:** Playwright drives its own browser builds, not Tauri's WebKitGTK webview. It is still useful against the plain Vite dev server with Tauri's IPC mocked, which tests the React UI cheaply but not the real app.

**Flags:** The Tauri docs page for this carries no experimental label, but it lists macOS as supported only through the service's own driver, and the CrabNebula route needs a paid key. We are Linux first, so this does not bite yet. The pairing with a real Core process (socket, fake agent) is ours to design.

**Verdict:** Add when the first end-to-end user flow works (connect to Core, show a conversation). Until then, unit tests plus manual runs.

## Git hooks

**Recommended:** Keep prek and the current hook list. Add:

- **Local hooks** (`repo = "local"`, `language = "system"`) for `cargo fmt --check` and `cargo clippy`. Clippy is slow, so run it on the `pre-push` stage and in CI, not on every commit. This needs `pre-push` added to `default_install_hook_types`.
- **Typecheck** on `pre-push` (`pnpm -r typecheck`), for the same reason.
- **SITEMAP check**: a small script that fails if a file in `docs/` is not linked from its SITEMAP. This is a mechanically checkable rule, so it belongs in a hook.
- **Secret scanning** with `gitleaks`: the repo is public. `detect-private-key` is already there but only catches keys.

**How the tools plug in:** Biome (`biome-check`), rumdl, tombi, shellcheck and commitizen are already there. Biome covers JavaScript, TypeScript, JSON and CSS. `rustfmt` and `clippy` are Rust and go in as local hooks.

**Verdict:** Day one for Rust and SITEMAP hooks as soon as the files exist. Gitleaks: day one.

## Commit conventions, changelog and release

**Recommended:** Keep commitizen for the commit-message check. Use `cz bump` for version and changelog when the first release is cut.

**Is versioning needed?** Not yet. Nothing is published. Changesets exists for publishing several npm packages; we publish none, so skip it. A Tauri app has its version in `tauri.conf.json`, `Cargo.toml` and `package.json`, and those must be kept in step at release time. Commitizen can update several files at a bump, but the exact config for a Cargo and npm mix was not checked.

**Verdict:** Add when the first release is cut. Changesets: skip.

## CI

**Recommended:** Extend the existing workflow with three jobs, using `jdx/mise-action` for tools as today:

1. **Repository checks** (exists): `prek run --all-files`, which includes Biome, rumdl and the rest.
2. **JavaScript**: `pnpm install --frozen-lockfile`, typecheck, test.
3. **Rust**: `cargo fmt --check`, `cargo clippy -- -D warnings`, `cargo test`, on Ubuntu with Tauri's Linux packages (`libwebkit2gtk-4.1-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf` and others from the Tauri prerequisites page), and `swatinem/rust-cache`.
4. **Tauri build smoke test**: `tauri build` once on pushes to `main` only, since it is slow.

Windows and macOS builds: later, after the Linux-first decision changes.

**Notes:** Use path filters so a docs-only pull request does not build Rust. Once the checks stabilise, make the job names required in the `Protect main` ruleset.

**Verdict:** Day one for jobs 2 and 3 as soon as there is code. Job 4: add when `desktop` builds.

## Dependency updates

**Recommended:** Keep Dependabot, which is already set up for GitHub Actions with a monthly schedule, a seven-day cooldown, grouped minor and patch updates, and major versions ignored. Add `npm` (it understands pnpm workspaces and catalogs) and `cargo` entries in the same style.

**Why not Renovate:** More powerful (cross-ecosystem grouping, a `minimumReleaseAge` option, support for `mise.toml`), but another bot and a config to maintain. Reconsider if Dependabot cannot keep `mise.toml` or catalogs current.

**Flag:** `mise.toml` uses `latest` with a lockfile, so tool updates happen through `mise upgrade`, and it was not checked whether Dependabot reads `mise.lock`.

**Verdict:** Day one, one config file edit.

## Dependency, licence and secret checks

| Check                                                 | Tool                                                                                                                                                        | Verdict                                      |
| ----------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| JavaScript supply chain                               | pnpm 11+ defaults (release-age delay, no exotic sub-dependencies, blocked build scripts); `pnpm audit` in CI with `auditLevel` set in `pnpm-workspace.yaml` | Day one                                      |
| Rust advisories, licences, duplicate and source rules | `cargo-deny` (one tool, replaces `cargo-audit`)                                                                                                             | Add when the first `Cargo.lock` is committed |
| Secrets                                               | GitHub secret scanning with push protection (free on public repos), plus the `gitleaks` hook                                                                | Day one, GitHub setting is one click         |
| Vulnerability alerts                                  | Dependabot alerts (a repository setting)                                                                                                                    | Day one                                      |
| Licence report                                        | none yet                                                                                                                                                    | Skip until we ship binaries                  |

**Why `cargo-deny` over `cargo-audit`:** `cargo-audit` checks only RustSec advisories. `cargo-deny` checks advisories, licences, banned crates and registries in one config. Not re-verified in this research; this is the common recommendation.

## Schema validation for the protocol

**The key point:** The desktop webview cannot open a Unix socket, so the Rust side of Tauri holds the socket to Core and forwards messages. If Rust forwards each message as opaque JSON, then only TypeScript programs (Core, CLI, the desktop UI) read the protocol, and they can all share one TypeScript package. No cross-language code generation is needed.

**Recommended:** A TypeScript schema library inside `packages/protocol`, with types inferred from the schemas and every frame validated at the socket boundary on both sides.

**Choice for the owner (not verified in this session):**

| Library | Strength                                               | Cost                                      |
| ------- | ------------------------------------------------------ | ----------------------------------------- |
| Zod     | Largest ecosystem, JSON Schema export built in (Zod 4) | Larger bundle in the webview              |
| Valibot | Smallest bundle, modular                               | Smaller ecosystem, JSON Schema via add-on |
| TypeBox | Schemas are JSON Schema already                        | Different style to read                   |

Recommendation: Zod, because one schema can later export JSON Schema for a non-TypeScript client. Check Pi's own schema helper (`@earendil-works/pi-schema`, used for Durable tool parameters) in case reusing it for the protocol is simpler.

**Tauri commands:** The few Rust commands the webview calls (connect, send frame, quit) are tiny. `tauri-specta` can generate TypeScript for them, but its Tauri v2 line was still at release candidate 29 (2026-11-13), so hand-write these few types or wait. Skip it for now.

**Rust types for the protocol:** Skip. If Rust ever needs to read messages, export JSON Schema from the TypeScript schemas and generate Rust structs from it (for example with `typify`), so TypeScript stays the source of truth. Flag: not tried.

**Verdict:** Day one for the TypeScript schemas. Rust generation: add when Rust must understand a message.

## Logging

**Recommended:**

- **Core**: `pino` (structured JSON lines, fast), writing under `~/.workstation/logs`, with one child logger per studio or run. Rotation: add when the files grow.
- **Rust**: the `tracing` crates with the official `tauri-plugin-log`, which can also receive the webview's `console` output.
- **Durable**: it accepts a telemetry context and an `onReport` callback for faults, and the telemetry is a no-op if omitted. Wire `onReport` to the logger on day one.

**Not verified here:** current `pino` and plugin versions, and rotation options.

**Verdict:** Day one, minimal. Metrics and tracing: add when there is a question we cannot answer from logs.

## Dev experience

**Recommended:**

- **Core restarts**: `node --watch` with Node's built-in type stripping, as Pi's examples do. No `tsx` or `ts-node`.
- **Running everything**: `mise run dev` starts Core in watch mode and `tauri dev` (which starts Vite through `beforeDevCommand`) in parallel.
- **Separate dev data**: point dev runs at a different folder (for example `WORKSTATION_HOME=~/.workstation-dev`) so development never touches real conversations. This is a suggestion; the data folder rules are in [Where the service keeps its data](storage-locations.md).
- **Environment**: `mise` already loads `.env` and `.gitignore` already allows `.env.example`. Validate environment variables with the same schema library at startup. Core's real configuration lives in `~/.workstation`, not in environment variables.

**Replaces:** `concurrently`, `nodemon`, `tsx`, `dotenv`.

**Tailwind:** class sorting in Biome (a rule named `useSortedClasses`) was not checked. If it works, no Prettier plugin is needed.

**Verdict:** Day one.

## Bundling and packaging

**Core bundle:** `tsdown` (Rolldown-based, the successor to `tsup`) or plain `esbuild`, producing one ESM file. `tsdown` was still on 0.x with breaking changes at 0.22, so `esbuild` is the safer pick; both are small decisions. Libraries in the repo need no bundling, since they ship as source.

**Single binary:** Node's single executable feature could remove the need for Node on the user's machine. Not checked with `node:sqlite`; test before relying on it.

**Desktop:** The Tauri bundler makes `.deb`, `.rpm` and AppImage on Linux. Flatpak and Snap are separate guides, and a sandbox makes a systemd user service from the app awkward, so start with `.deb` and AppImage. This is my inference, not from the docs.

**Shipping Core as a daemon:** The decision is that Core starts at login through a systemd user service, and the app starts it if missing. Tauri's `externalBin` (sidecar) bundles an executable with the app, with a file name per target triple. The app can ship Core that way, then write `~/.config/systemd/user/workstation-core.service` pointing at it, and enable it (`systemctl --user enable --now`). Running Core as a sidecar child process would tie its life to the window, which contradicts the Core decision, so use the sidecar only as the delivery mechanism.

**Verdict:** Add when the first installable build is wanted. Until then Core runs from source.

## Docs checks

**Recommended:**

- **rumdl**: already in place. It may already check relative links (its MD057 rule); confirm.
- **SITEMAP check**: see [Git hooks](#git-hooks).
- **`lychee`** (link checker, `lychee-action@v2`): for external links, on a weekly schedule that opens an issue, not on every pull request, because external sites fail for reasons that are not ours.

**Verdict:** SITEMAP check day one. `lychee`: add when the docs have more than a handful of external links.

## Editor setup

**Recommended:** Keep `.editorconfig`. Add `.vscode/extensions.json` recommending the Biome, rust-analyzer, Tauri, tombi and Vitest extensions, and `.vscode/settings.json` that makes Biome the formatter and format on save. The template's `.vscode` folder was removed earlier, so start small.

**Flag:** Confirm exact extension IDs when writing the file. Whether `rumdl` has an editor extension was not checked.

**Verdict:** Day one.

## Not considered yet

Things nobody has decided and that this research did not cover in depth:

- **`AGENTS.md`**: the repo conventions call for it, and the repo has none yet.
- **Tauri security**: capability files, content security policy, and what the webview may call.
- **Signing and auto-update**: `tauri-plugin-updater` and signing keys. Needed with the first public release.
- **Repository settings**: secret scanning, push protection, which CI checks are required.
- **Cargo workspace layout**: with a single crate in `apps/desktop/src-tauri` no root `Cargo.toml` is needed. If a studio gets a Rust worker, add a root Cargo workspace then.
- **Unused code and dependency detection**: `knip` for JavaScript, `cargo-machete` for Rust. Add when the repo has grown.
- **Package boundaries**: a rule that studios import only the public studio interface. Could be a Biome restriction or a small check script. Not designed.
- **Component workshop** (Storybook) and **visual regression**: skip unless the UI grows.
- **Error and crash reporting**: none, local-first. Revisit only with an opt-in decision.
- **Performance tests and benchmarks**: Vitest has a benchmark mode. Add when a number matters.
- **Process supervisor tests**: crash and restart of Core and studios belong to the supervisor design.
- **Internationalisation, accessibility checks**: not discussed.
- **Windows and macOS builds**: the first decision is Linux first, so these wait.

## Open choices for the owner

1. Rust pin: `rust-toolchain.toml` (recommended) or `mise` only.
2. Node version: 26 (recommended) or a different line.
3. Schema library: Zod (recommended), Valibot or TypeBox.
4. Should `mise run` be the one front door for all commands (recommended), or do you want plain `pnpm` scripts at the root as well?
5. Is it acceptable that desktop end-to-end tests wait until the first real flow exists?

## Sources

Checked on 2026-12-09 and 2026-12-10. Facts marked "not verified" were not.

- [pnpm 11 release notes](https://pnpm.io/blog/releases/11.0) and [pnpm settings](https://pnpm.io/settings)
- [Dependabot support for pnpm catalogs](https://github.blog/changelog/2025-02-04-dependabot-now-supports-pnpm-workspace-catalogs-ga/)
- [Nx's comparison with Turborepo](https://nx.dev/docs/guides/adopting-nx/nx-vs-turborepo) (written by Nx)
- [mise monorepo tasks](https://mise.jdx.dev/tasks/monorepo.html), [task configuration](https://mise.jdx.dev/tasks/task-configuration.html) and [Rust](https://mise.jdx.dev/lang/rust.html)
- [Node.js release schedule changes](https://nodejs.org/en/blog/announcements/evolving-the-nodejs-release-schedule)
- [TypeScript 7.0](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)
- [Vitest 5](https://v5.cn.vitest.dev/blog/vitest-5)
- [Biome changelog](https://biomejs.dev/internals/changelog/)
- [Pi Durable README](https://raw.githubusercontent.com/earendil-works/pi/main/packages/durable/README.md)
- [Tauri WebDriver testing](https://v2.tauri.app/develop/tests/webdriver/), [prerequisites](https://v2.tauri.app/start/prerequisites/), [GitHub pipelines](https://v2.tauri.app/distribute/pipelines/github/), [sidecars](https://v2.tauri.app/develop/sidecar/) and [distribution](https://v2.tauri.app/distribute/)
- [tauri-specta on docs.rs](https://docs.rs/crate/tauri-specta/latest)
- [lychee-action](https://github.com/lycheeverse/lychee-action)

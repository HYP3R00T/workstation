# Repo tree and the name Core

A proposal the owner agreed to in discussion (2026-12-10). It is not a final design. Anything under **Open** is not agreed.

The JavaScript part of the tree was created on 2026-12-10: `apps/core` and `apps/web`, each a minimal placeholder. `apps/desktop`, `packages/` and `studios/` do not exist yet. A terminal client is not planned for now.

## Naming

- The background service that runs Pi Durable is called **Core**. The owner approved it from Daemon, Core, Host, Engine and Hub. If that turns out to be ambiguous, treat Core as the working name.
- "Daemon" describes only how Core runs: in the background, with no window.
- Existing docs still say "service". They will be renamed later, not now.

## Repo tree

One repo:

```text
apps/
  core/        the background service
    adapters/
    ask-human/
    protocol/  message shapes, as Zod schemas (in src/protocol)
    studios/   the studio loader
    supervisor/
  web/         web UI, a static Vite and React app that Core serves
  desktop/     Tauri app, a pure client (not created yet)
studios/
  <name>/
    studio.json
    server/
    worker/
    ui/
```

- The folders inside `apps/core` are plain folders, not packages.
- The protocol lives in Core, in `apps/core/src/protocol`. It becomes `packages/protocol` only when a second program, such as `apps/web`, needs to import it.
- A workspace package can ship TypeScript source with no build step. Node strips types only outside `node_modules`, but pnpm links workspace packages by symlink, so Node resolves the import to the package's real folder and strips it there. This was tested on 2026-12-10.
- The owner's first studio is built inside this repo, under `studios/`, and moves out later.

## Rules

- Apps are things you run. Packages are things other code imports.
- Start as a folder inside an app. Split it into a package only when a second program needs it.
- Studios use only the public studio interface. They never reach into `apps/core` internals, so a studio can move out by copying its folder.
- A `studio-sdk` package may be extracted later, once the interface settles.

## Growth

- A new client goes in `apps/`.
- A new studio goes in `studios/`.
- Shared code becomes a `packages/` entry on its second use.

## Open

- How Rust and Node build together: the package manager and the task runner.

See [Service architecture](service-architecture.md) for the process decisions this tree follows, and [What is a studio?](what-is-a-studio.md) for the studio parts.

# Repo tree and the name Core

A proposal the owner agreed to in discussion (2026-12-10). It is not a final design. Anything under **Open** is not agreed.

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
    studios/   the studio loader
    supervisor/
  desktop/     Tauri app, a pure client
  cli/         terminal client
packages/
  protocol/    message shapes shared by core and clients
studios/
  <name>/
    studio.json
    server/
    worker/
    ui/
```

- The folders inside `apps/core` are plain folders, not packages.
- `packages/protocol` is the only shared package.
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

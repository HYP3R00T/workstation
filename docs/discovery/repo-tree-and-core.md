# Repo tree and the name Core

A proposal the owner agreed to in discussion (2026-12-10). It is not a final design. Anything under **Open** is not agreed.

The JavaScript part of the tree was created on 2026-12-10: `apps/core` and `apps/web`. The same day the first slice filled them in and added `packages/protocol` (see [First slice](first-slice-protocol.md)). `apps/desktop` and `studios/` do not exist yet. A terminal client is not planned for now.

## Naming

- The background service that runs Pi Durable is called **Core**. The owner approved it from Daemon, Core, Host, Engine and Hub. If that turns out to be ambiguous, treat Core as the working name.
- "Daemon" describes only how Core runs: in the background, with no window.
- Existing docs still say "service". They will be renamed later, not now.

## Repo tree

One repo:

```text
apps/
  core/                  the background service
    src/
      main.ts            starts Core from the command line (flags, signals, exit codes)
      core.ts            starts and stops Core: wires the parts below together
      auth/              owner token, one-time login codes, browser sessions, rate limit
      cli/               small commands that talk to a running Core (login-link)
      conversation/      the Durable conversation, and Durable entries turned into protocol items
      http/              the HTTP routes, the SSE stream and static file serving
      logging/           the JSON-lines log under ~/.workstation/logs, redaction, rotation
      preferences/       the owner's settings and key rules, with revision checks
      providers/         model providers on Pi's registry, their credentials, sign-ins, the stub model
      storage/           the data folder (~/.workstation), owner-only files, the single-Core lock
      testing/           test helpers and a fake provider; used by tests and browser checks only
      (planned) adapters/, ask-human/, studios/ (the studio loader), supervisor/
  web/                   web UI, a static Vite and React app that Core serves
    src/
      main.tsx           mounts the app
      app/               the shell (primary sidebar, side list, inspector, status bar, drawers), which screen shows, the app's commands
      features/          one folder per feature, holding its components and hooks
        account/         sign-in page, signed-in browsers, sign-out
        appearance/      themes: the Appearance tab, the theme editor, the theme picker, import and export
        chat/            the transcript, Markdown and code blocks, the message box, the event stream hook
        conversations/   the selected machine's projects and conversations
        machines/        the machine dropdown, the machines list and Preferences' machine tabs: the Cores this browser can reach
        models/          providers, sign-ins to them, the model picker, the thinking level
        studios/         the selected machine's studios (an empty state until studios exist)
        palette/         the command palette
        preferences/     the Preferences page, its tabs, and the preferences hook
      lib/               small shared helpers, such as calling Core's API and applying the theme
      styles/            global CSS (Tailwind)
      commands/          the command registry, context keys, `when` clauses, key bindings
      components/        shared components of the app's own, such as the sidebar header and status dot
        ui/              shared UI components, added with the shadcn CLI
  desktop/               Tauri app, a pure client (not created yet)
packages/
  protocol/              message shapes between Core and its clients, as Zod schemas, the settings list and the themes
studios/
  <name>/
    studio.json
    server/
    worker/
    ui/
```

- The folders inside `apps/core` are plain folders, not packages. Core's folders are by responsibility; the web app's are by feature, with shared code beside them.
- Tests sit next to the code they test, as `<name>.test.ts`. Tests of the whole Core (`core.test.ts`, `recovery.test.ts`) sit next to `core.ts`. Node's test runner finds them all.
- A folder named "(planned)" above does not exist yet. It is where that work goes when it starts.
- The protocol started in Core, in `apps/core/src/protocol`, to become `packages/protocol` once a second program needed it. The web app did in the first slice, so it moved there on 2026-12-10. The web app imports its types only.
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

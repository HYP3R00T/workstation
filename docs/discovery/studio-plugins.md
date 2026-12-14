# Studio plugins

Design only, no code. Started 2026-12-14. Replaces the open question "how does a studio's interface talk to the backend" in [What is a studio?](what-is-a-studio.md) and revives the extension loader that [Engine seam and layers](engine-seam-and-layers.md) deliberately left unbuilt.

## Decided by Rajesh (2026-12-14)

- Studios use the Obsidian-style code plugin model. A studio's JavaScript is loaded into Workstation and may change almost anything. It is not sandboxed.
- A catalog is a plain JSON list of repositories. People can also drop a studio folder in by hand.
- A studio is developed inside Workstation with any agent. Viewing and running it is part of Workstation.
- The base and the platform stay ours. Plugins build on top and are integrated well.
- Alpha: no backwards compatibility, fast iteration, `main` stays sacred, everything is tried on `dev` first.
- The first studio (video) is built inside this repo in a `studios/` folder and migrated out later.
- Order of discussion: first what a studio is on disk, its manifest, and what it can hook into on the Core side and the web side. Then the rest.

## Consequences we accept, stated plainly

- A plugin shares the page and the process with the platform. A bug in a studio can break the whole web app or Core, not only that studio.
- There is no permission layer, by Rajesh's earlier decision. A plugin can do whatever the user can. Installing from the catalog means running someone's code. The catalog should therefore be a list the owner chooses, not an open store, until we say otherwise.
- Desktop (Tauri) and browser load the same React UI, so one plugin works in both.
- CLI and terminal clients cannot render a plugin's screens. A studio's Core-side tools and events must work without its screens.
- Because the agent edits studios, a broken studio must not trap the user: Workstation needs a safe mode that starts with all studios off.

## First aspect: what a studio is on disk (suggested, not agreed)

One folder, one manifest, up to two parts. Both parts are optional.

```text
studios/video/
  studio.json        manifest
  core/index.ts      runs inside Core: tools, routes, events, background work
  web/index.tsx      runs inside the web app: screens, commands, header chips
  AGENTS.md          how an agent edits this studio
  skills/            optional, found like any other skills folder
```

Manifest (small on purpose):

```json
{
    "id": "video",
    "name": "Video studio",
    "version": "0.1.0",
    "workstation": "dev",
    "core": "core/index.ts",
    "web": "web/index.tsx"
}
```

- `id` is the folder-safe name and the namespace for everything the studio registers.
- `workstation` is the platform version it was built against. In alpha it only records the commit or "dev" and is not checked.
- No permissions list, because there is no permission layer.

### What the Core part can hook into (suggested)

The same contract the built-ins already use (`builtins/index.ts`: manifest plus a group factory), widened:

| Hook              | What it does                                                              |
| ----------------- | ------------------------------------------------------------------------- |
| tools             | A tool group, switched on and off like any other group                    |
| routes            | HTTP routes under `/studios/<id>/` on Core, with the same sign-in         |
| events            | Append studio events for the agent and read them (see studio events note) |
| storage           | A data folder at `~/.workstation/studios/<id>/`                           |
| start and stop    | Called when the studio wakes or sleeps (see studio life cycle note)       |
| skills and agents | Folders the existing scanners pick up                                     |

Everything the plugin gets is our own types. Pi packages stay behind the engine seam, so a plugin never imports Pi.

### What the web part can hook into (suggested)

| Hook         | What it does                                                                         |
| ------------ | ------------------------------------------------------------------------------------ |
| screens      | A page or panel mounted in the app shell                                             |
| commands     | Entries in the command palette and key bindings                                      |
| header chips | Status shown in the conversation header                                              |
| context      | Structured data from the screen handed to the agent (the "UI to agent context" idea) |

Screens use `@workstation/ui`, which stays project-agnostic.

## Open for later aspects

- How the web part is built and loaded: Core builds it with Vite on demand, or the studio ships a built bundle.
- Install flow, the catalog file format and updates.
- Reload and rollback when an agent edits a studio, and safe mode.
- How a studio talks to its Core part (its own routes versus a shared studio channel).
- How `studios/` in this repo migrates out.

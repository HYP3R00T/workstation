# Studio plugins

Written 2026-12-14 as design only; the loader was built from it on 2026-12-17. This is a proposal, not an agreed design: only the section "Decided by Rajesh" is decided. Everything else is what Claude would build if left to choose, written so Rajesh can change any point.

It replaces the open question "how does a studio's interface talk to the backend" in [What is a studio?](what-is-a-studio.md) and revives the extension loader that [Engine seam and layers](engine-seam-and-layers.md) deliberately left unbuilt. It builds on [Service architecture](service-architecture.md), [Studio events and conversations](studio-events-and-conversations.md) and [Studio life cycle and sleep](studio-life-cycle-and-sleep.md).

## Decided by Rajesh (2026-12-14)

- Studios follow the Obsidian code plugin model. A studio's JavaScript is loaded into Workstation and may change almost anything. It is not sandboxed.
- A catalog is a plain JSON list of repositories. People can also drop a studio folder in by hand.
- A studio is developed inside Workstation with any agent. Viewing and running it is part of Workstation.
- The base and the platform stay ours. Plugins build on top and are integrated well.
- Alpha: no backwards compatibility, fast iteration, `main` stays sacred, everything is tried on `dev` first.
- The first studio (video) is built inside this repo in a `studios/` folder and migrated out later.
- A studio is project-like. It must not be able to trigger conversations outside its own scope, including another studio's.
- No per-tool permission layer (decided 2026-12-13). Approval lives in instructions through `ask_human`.

## The idea in one paragraph

A studio is a folder you can clone. It has up to two parts: a Core part that runs inside Core and gives the agent tools, routes and background work, and a web part that adds screens to the app. Core compiles the web part on demand and serves it. The two parts never talk directly. They both talk through Core, under the studio's own path. You develop a studio by opening a conversation whose working folder is the studio, and the agent edits files while the screen reloads.

## What runs, and where

| Thing                 | Where it runs                               | What it is                                                      |
| --------------------- | ------------------------------------------- | --------------------------------------------------------------- |
| Core                  | One background process                      | Agents, conversations, sign-in, HTTP and SSE, the studio loader |
| A studio's Core part  | Inside Core                                 | Tools, routes, events, storage, a start and stop hook           |
| A studio's heavy jobs | Separate worker processes the studio starts | ffmpeg, renders, long scripts. Core's supervisor restarts them  |
| The web app           | The browser page or Tauri window            | One React app, shared by browser and desktop                    |
| A studio's web part   | Inside the web app's page                   | Screens, commands, header chips. It is not a server             |

There is no per-studio server. The "server that handles clicks" is Core, under `/studios/<id>/`.

## What a studio is on disk

```text
studios/video/
  studio.json        manifest
  core/index.ts      runs inside Core
  web/index.tsx      runs inside the web app
  AGENTS.md          how an agent edits this studio
  skills/            optional, found like any skills folder
  agents/            optional, found like any agents folder
```

- Both parts are optional. A studio with no web part works from the CLI. A studio with no Core part is only screens.
- The folder is its own git repository. Sharing is a repository URL, rollback is `git`, and personal data stays out because data lives elsewhere (below).

Manifest, small on purpose:

```json
{
    "id": "video",
    "name": "Video studio",
    "description": "Review and edit videos with an agent",
    "version": "0.1.0",
    "workstation": "dev",
    "core": "core/index.ts",
    "web": "web/index.tsx"
}
```

- `id` is the folder-safe name and the namespace for everything the studio registers.
- `workstation` records which platform commit the studio was built against. In alpha it is not checked.
- There is no permissions list, because there is no permission layer.

## Where studios live

- Installed and personal studios: `~/.workstation/studios/<id>/`.
- During the build of the first one: `studios/video/` in this repo, loaded the same way through a configured extra folder. Moving it out later means moving the folder and changing that setting.
- Studio data (state, events, caches) is not in the studio folder. It lives in `~/.workstation/studio-data/<id>/` so the code can be cloned, reset or rolled back without losing or leaking data. Media stays in the user's own folders, as decided in What is a studio.
- Every studio is off until switched on, with the same on/off switch that tools and skills have, at machine and project level.

## The Core part

A studio exports one function. Core calls it with a context that is scoped to this studio.

```ts
// studios/video/core/index.ts (shape, not final names)
export default function activate(ctx: StudioContext) {
    ctx.tools.register(cutClip); // joins the tool catalog as a group "studio:video"
    ctx.routes.post("/render", render); // served at /studios/video/render
    ctx.events.on("feedback", wakeAgent); // see studio events note
    ctx.onStart(() => {}); // wake
    ctx.onStop(() => {}); // sleep
}
```

What the context offers:

| Hook             | What it does                                                    |
| ---------------- | --------------------------------------------------------------- |
| `tools`          | A tool group, switched on and off like any other group          |
| `routes`         | HTTP routes under `/studios/<id>/`, behind the same sign-in     |
| `events`         | Append and read this studio's events; wake its agent            |
| `conversations`  | Create, list, read and send to this studio's conversations only |
| `storage`        | This studio's data folder                                       |
| `workers`        | Start and stop heavy worker processes, supervised by Core       |
| `onStart/onStop` | Wake and sleep                                                  |

The context uses our own types. A studio never imports Pi. This follows the engine seam rule that only the engine touches Pi packages.

## The web part

```tsx
// studios/video/web/index.tsx (shape, not final names)
export default function activate(ctx: StudioWebContext) {
    ctx.screens.add({ id: "timeline", icon: "film", component: Timeline });
    ctx.commands.add({
        id: "video.render",
        icon: "play",
        run: () => ctx.api.post("/render"),
    });
    ctx.header.chip({ icon: "film", label: () => status });
    ctx.agent.context(() => ({ selectedClip })); // structured screen state handed to the agent
}
```

| Hook       | What it does                                                                                         |
| ---------- | ---------------------------------------------------------------------------------------------------- |
| `screens`  | A page or panel mounted in the app shell                                                             |
| `commands` | Entries in the command palette and key bindings                                                      |
| `header`   | Chips in the conversation header, like the agent and skill chips                                     |
| `agent`    | Structured data from the screen sent with the next message (the UI-to-agent context idea)            |
| `api`      | A client already pointed at `/studios/<id>/` and this studio's event stream. It reaches nothing else |

React and `@workstation/ui` are provided by the app so a studio does not bundle its own copy. Screens follow the [UI conventions](ui-conventions.md): icons over words. `@workstation/ui` stays project-agnostic.

## How Core and the web app connect

1. At start, Core scans the studio folders and reads each `studio.json`.
2. For each enabled studio, Core imports the Core part and calls `activate(ctx)`.
3. Core mounts the studio's routes under `/studios/<id>/` and lists studios at `GET /studios`.
4. The web app fetches `/studios`. For each enabled studio with a web part, it imports `/studios/<id>/web.js` and calls `activate(ctx)`.
5. Screens call the studio's routes. The studio's Core part answers, uses its tools and conversations, and pushes events down the one SSE stream.

Only HTTP and SSE connect the two sides. The rest of the app (conversations, projects) still talks to Core as it does today.

## How the web part is built

Core owns the build. The studio ships source.

- **On open:** Core compiles `web/` with Vite and serves the result at `/studios/<id>/web.js`.
- **While editing:** Vite watches the folder and the page reloads. This is the fast loop that agents need.
- **If the build breaks:** Core keeps serving the last good build, and the studio's panel shows the compiler error. The user is never left with a blank page.
- **For release:** the same build can be saved as a pre-built bundle in the repository, so people who install a studio do not need to build it. Optional later.

The build is a step in Core, not a separate application.

## The boundary: a studio is project-like

A studio owns its conversations the way a project does. Conversations it creates carry its id.

- The context has the studio's id built in. A studio can create, list, read and send to its own conversations only. It cannot name another studio's conversation or a normal project's.
- Routes and the event stream are per studio, and Core checks the id on every call.
- A test like the existing `seam.test.ts` and `door.test.ts` fails if studio code imports Core or web internals instead of the studio API.
- The agent in a studio conversation gets the studio's tools and the studio folder as its working area, plus whatever folders the user added.

This is a guardrail against mistakes and against an agent editing a studio carelessly. It is not a wall. With no sandbox, a determined plugin can still import around it. We say so openly rather than promise isolation.

## Install, catalog and updates

- **Drop in:** copy a folder into `~/.workstation/studios/`. Core finds it on the next scan.
- **Catalog:** a JSON file anywhere you can fetch, listing studios:

```json
{
    "name": "My studios",
    "studios": [
        {
            "id": "video",
            "name": "Video studio",
            "repo": "https://github.com/someone/video-studio",
            "description": "Review and edit videos"
        }
    ]
}
```

- No catalog is built in. You add catalog URLs yourself, so you choose whose code you can see.
- **Install:** `git clone` into the studios folder, shown with the repo URL and a one-time confirmation. Studios run as you, and the confirmation says so.
- **Update:** `git pull`. The studio is reloaded. In alpha there is no version compatibility check.
- **Remove:** switch off, then delete the folder. Studio data stays until you delete it.

## What it feels like to develop one

1. You ask for a new studio in a conversation. Core scaffolds `studios/<id>/` from a template with a manifest, a stub Core part, a stub screen and an `AGENTS.md`.
2. A conversation opens with that folder as its working folder. It is scoped to the studio, so anything it triggers stays inside it.
3. You see the studio's screen beside the chat. The agent edits files, the screen reloads, and you click around and say what's wrong.
4. If a change breaks the build, the last good screen stays and the error shows. Undo is `git`.
5. The agent can use any model or any agent you have, because it is only editing files in a folder.
6. When it is good, you commit it in the studio's own repo and push it. It can go in a catalog.

## How using one feels

- A studio's screens appear in the app next to conversations. Its commands appear in the palette. Its chips show in the conversation header.
- Clicking in a screen sends a structured message to the studio's conversation (for example "this clip, this frame, this note") so you do not retype context.
- The agent's studio tools are in its tool list only while the studio is on.
- With the window closed, the Core part and workers keep running as the studio's life cycle allows. When you open the app again, the screens reconnect and get a fresh snapshot.

## What happens when something breaks

- **Studio throws on load:** Core switches it off, records the error, and shows it in the studios list. Core and other studios keep running.
- **Studio hangs or crashes a worker:** the supervisor restarts the worker. After repeated crashes the studio's agent is asked to look, but only after it asks you with `ask_human`, as already decided.
- **Studio corrupts Core or the page:** safe mode. Starting Workstation with all studios off lets you fix or remove the studio. This is the rescue when an agent breaks one.
- **The honest limit:** the Core part runs inside Core, so a bad enough bug can still take Core down. Safe mode and the supervisor recover from it, they do not prevent it.

## Three gaps, filled (2026-12-17)

Claude's defaults, chosen while building the loader so the build could go on. Each is easy to change while only one studio uses the contract.

### Reload

- **Core part.** Core watches the studio folder. On a change it imports the new code first, under a fresh URL so Node does not hand back the cached module. If the import fails, the running version stays and the error shows in the studio's status. If it imports, Core stops the old version (its `onStop`, then every tool, route and listener it registered is taken back) and activates the new one. If the new one throws in `activate`, Core takes back what it registered and activates the old one again. A studio's own state must therefore live in its storage, not in module variables: a reload starts the module from nothing.
- **Old code stays in memory.** Node cannot unload a module, so each reload leaves the old one behind. A restart of Core clears it. Acceptable for alpha.
- **Web part.** Core bundles `web/index.tsx` with esbuild into one ES module, with React, `@workstation/ui` and `lucide-react` taken from the app instead of bundled. A failed build keeps the last good bundle and records the error. Every successful build bumps the studio's version, which the app sees on its studio stream and re-imports, remounting the screen. Screen state is lost on reload; anything worth keeping goes through Core.

### Agent ownership

- **A studio has one project of its own.** Switching a studio on for the first time makes a project named after it, whose first folder is the studio folder, marked with the studio's id. You add media folders to it like any project's folders. Its instructions, tools, skills and model are the project's, set where every project's are.
- **Its conversations are that project's conversations.** The development conversation, where you ask an agent to change the studio, is an ordinary conversation there. Conversations the studio opens itself are too, so they show in the project and the inbox like any other.
- **Boundaries are keys.** `ctx.conversations.open(key, title)` finds the conversation the studio opened under that key, or makes one. The video studio uses one key per video version (`ep12/v2`), so a new version starts clean, as decided in Studio events and conversations. Archived ones are not reused.
- **A studio reaches only its own project.** Its context has its project built in. It cannot name a conversation by number or reach any other project.
- **A studio's message is not the owner's.** What a studio sends arrives with source "studio" and system trust: information, never approval. A gesture in a studio is still carried by code the agent may have written, so it cannot approve a step. Where approval matters the agent asks with `ask_human`, as decided.

### Chat cards

- **A studio may draw its own tools' calls.** The web part registers a card for a tool name with `ctx.cards.tool(name, Component)`. The chat draws that tool's call with the studio's component, given the call's arguments, its result and whether it is still running. Any other tool keeps the usual row. If the component throws, the usual row is drawn instead.
- **A studio's messages are marked.** A message a studio sends shows a small header with the studio's name, like a schedule's.
- **Clicking through.** A card may call `ctx.open(screen, params)` to open the studio's screen beside the chat at the right place (this clip, this frame).

## What was built (2026-12-17)

Steps 1 to 3 of the build order, in one piece.

- **Core** (`apps/core/src/studios/`): Core looks in `~/.workstation/studios/` and the folders listed in Preferences, Studios. A studio switched on gets its project, then its Core part is bundled with rolldown and imported, so a change to any of its files is picked up. Its routes are served at `/api/studios/<id>/api/...`, its stream at `/api/studios/<id>/stream`, and its screens at `/api/studios/<id>/web.js` and `web.css`. Switches and extra folders are kept in `core/studios.json`, and data in `~/.workstation/studio-data/<id>/`.
- **Styles.** The app's stylesheet has only the classes the app uses, so Core also builds each studio's Tailwind classes with the app's theme (`@workstation/ui/theme.css`), plus the studio's own `styles.css` if it has one beside its screens.
- **The app** (`apps/web/src/features/studios/`): the Studios sidebar lists each switched-on studio's screens. A screen opens in the main area with a conversation of the studio's project beside it. A studio's tool cards draw in the chat, and its messages carry a studio chip.
- **The API** a studio imports is `@workstation/studio-api`, as types only.
- **Tests**: `studios.test.ts` covers switching on, routes and storage, the built screens and styles, tools offered only in the project, conversations by key with studio trust, and reload with the last good version kept.

Not built yet: safe mode, workers, the catalog and install by git, and the boundary test that a studio imports only the studio API.

## What CLI and other clients see

A CLI or terminal client cannot draw a web part. A studio's tools, routes, events and conversations still work, because they live in the Core part. A studio should therefore keep real work in its Core part and use the web part for display and input. Core's studio list tells a client which studios have screens.

## What we would change in Workstation

New:

- A studio loader in Core (`apps/core/src/studios/`): scan, manifest, switch, scoped context, safe mode, route mounting, web build and serving.
- A studio API package for studios to import (`packages/studio-api`), holding the types for the two contexts. It is the only platform package studios may import, and it fits the existing rule "apps are run, packages are imported".
- A web studio host in the app shell: the studios list, dynamic import, mount points for screens, commands and header chips.

Changed:

- Built-ins (`delegate`, `admin`, `schedule`) keep their manifest. The studio loader reuses the same door and the same on/off switches, so there is one extension contract with two sources (built-in and studio).
- Conversations get a studio id, alongside the project id, for the boundary.
- Preferences gets a Studios page: list, on/off, errors, add folder, add catalog.

Not changed: the engine seam, the protocol shape for ordinary conversations, `@workstation/ui`.

## What we would not build now

- Per-studio permissions, or a sandbox for studio code.
- A signed or reviewed store.
- Version compatibility checks between studios and the platform.
- Studio-to-studio dependencies.
- Running a studio's Core part as its own process. The folder shape allows it later if crashes prove painful: the context would go over the socket instead of being called in-process.

## Build order, each step tried on `dev`

1. Core loader: scan, manifest, switch, scoped context, safe mode. Proved with a tiny test studio that has one tool and one route.
2. Web host: the `/studios` list, the Vite build with last-good fallback, loading one screen, the scoped API client.
3. Boundary tests, including that a studio cannot reach another's conversations.
4. The video studio in `studios/video/`, the real test of the contract.
5. Catalog and install by git, and the Studios preferences page.
6. Migrating the video studio into its own repository.

Expect the contract to change after step 4. That is fine in alpha.

## Risks

- **Shared fate.** A studio shares Core's process and the page. Mitigated by the supervisor, safe mode and the fallback build. Not removed.
- **Trust.** Installing a studio runs someone's code as you. Mitigated only by choosing whose catalogs you add and seeing the repo URL.
- **Agent edits.** The agent can break the studio it is editing. Mitigated by git and the last-good build.
- **Two entry points.** The Core part and web part must stay in step. Mitigated by the route list being the only contract between them.
- **Contract churn.** The studio API will change often. Mitigated by keeping it small and having one studio (video) as the only consumer at first.

## Still open

- The names in the code shapes above are illustrative.
- Whether studio data should also be per project (a studio used on several projects) or only per studio.
- How a studio declares the extra folders it wants the agent to use (see the deferred item in What is a studio).
- Whether the Core part may add its own settings pages in Preferences, or only studio-level toggles.

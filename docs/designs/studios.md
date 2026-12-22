# Studios

A studio is a folder that adds screens and tools to Workstation, such as the video studio in `studios/video`. It is loaded like an Obsidian plugin: its code runs as the owner and is not sandboxed. The loader is `apps/core/src/studios`, the web side is `apps/web/src/features/studios`, and a studio is written against the types in `packages/studio-api`.

## On disk

```text
studio.json      id, name, description, and the two parts
core/index.ts    runs inside Core: tools, routes, events, storage
web/index.tsx    runs inside the web app: screens and tool cards
AGENTS.md        how an agent edits this studio
```

Either part can be left out. Both export `activate(ctx)`. They never talk to each other directly: screens call the studio's routes on Core. A client without screens can still use the Core part, so the real work belongs there.

Core looks in `~/.workstation/studios` and in the folders added in Preferences, Studios. It looks again every two seconds, so a studio folder that is added, changed or removed is noticed without a restart, and open pages are told. A `studio.json` that cannot be read is named with the reason, and the studio it broke keeps running as it was. Every studio is off until switched on. A studio's data is in `studios/<id>/` in the owner's folder, never in its code.

## What a studio may reach

- A studio has one project of its own, made when it is first switched on. Its conversations are that project's, and its tools are offered only there.
- `ctx.conversations.open(key, title)` finds the conversation it opened under that key or makes one. It cannot reach another project's or another studio's.
- What a studio sends has `system` trust: information, never the owner's approval.
- Its routes are under `/api/studios/<id>/api/`, behind the same sign-in.

This guards against mistakes. It is not a wall: a studio's code could work around it.

## Reloading

Core watches the folder. On a change it loads the new code first. If that fails, the running version stays and the error shows in the studio's status. If it works, the old version is stopped and everything it registered is taken back. State kept in a module's variables is lost, so a studio keeps its state in storage. Screens are built by Core with React and `@workstation/ui` taken from the app, and a failed build keeps the last good one.

A studio may draw its own tools' calls in the chat with `ctx.cards.tool(name, Component)`. If the card fails, the usual row is shown.

## Not built

Starting with every studio off after one breaks Core, worker processes that Core supervises, and installing from a catalog.

# This studio

A Workstation studio: a folder that adds screens and tools to Workstation. Keep this file true as you change it.

- `studio.json`: its name, the studio API it is written for, its two parts, and `programs`, the names of the programs it runs (such as `ffmpeg`), so that a missing one is pointed out. It reads its code and changes its data folder, and nothing else of the person's is there until `folders`, `network`, `sound`, `microphone` and `asksAgents` ask for it and the person agrees. It can also name what else the studio brings: `widgets`, `skills`, `agents`, `hooks`, `settings`, `commands`, `schedules`, `providers`.
- `core/items.ts`: what it does, as plain functions, tested in `core/items.test.ts`. `core/index.test.ts` tries the tools and routes as an agent and the screens use them, with `core/testing.ts` in place of Workstation. Run all with `node --test` in this folder.
- `core/index.ts`: runs in a process of its own. It keeps the data in a database, `ctx.db` (a few values fit `ctx.storage`), answers the screens with `ctx.routes`, and gives agents tools with `ctx.tools`. A tool with `action` is the person's too: `ctx.actions.run`, `<ctx.actions.Button>` and the palette.
- `widgets/open.astro`: a widget for Home, named in `studio.json`. It reads the studio's routes with `await widget.read("/items")`, is drawn again when the data changes, and what is pressed in it (`data-answer`) comes to the route `POST /widgets/open`.
- `web/index.tsx`: the screens. They fill the window but for Workstation's rail and status bar, with a message pill floating at the bottom, and draw their own way from one to another (`ctx.open`). They read the data with `ctx.api.use("/items")`, which reads it again when it changes, and `ctx.select` says what is selected, for when the person points at a part.

The screen should feel like an app on this computer, not like a website: what is pressed shows at once (as the tick here does, before the studio has answered), and what is on screen stays until the new is there.

A saved change is loaded within a second. When it fails, the last version that worked keeps running and the error is kept: read it with the `studios` tool.

- Import types from `@workstation/studio-api`, always with `import type`. The screens may also import `react`, `lucide-react` and `@workstation/ui`. The look is the studio's own: its colors, fonts and structure are yours to choose with the person, and its larger components are written here. `@workstation/ui` and the theme colors (`bg-card`, `text-muted-foreground`) are for a studio that should look like the app. Style with Tailwind classes or your own CSS.
- Keep no data in a variable: a reload loses it, and undo, which works by itself for the database and `ctx.storage`, does not reach it. Files the studio makes go in `ctx.dataFolder`, never beside its code.
- A program the studio starts must not hold up a route for more than 30 seconds: make it a job (`ctx.jobs`), which shows in Activity with Stop, says how far it is, and goes on after a restart.

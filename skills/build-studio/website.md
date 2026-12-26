# A website as a studio

The page stays as it is. What its server did moves into the Core part, and what it kept goes into the studio's database. Work on a copy: never change, move or delete the original.

## 1. Look before you say how

Read its README, its package.json, its pages and its server, without running anything. Find out and tell the person in a few sentences:

- **The front end.** Plain HTML, a project with a bundler (Vite, React, Vue, Svelte), or pages made by a server (PHP, Django, Next with server parts).
- **The back end.** Every address the page asks, and what each does. `rg "fetch\(|axios|/api/"` finds most.
- **What it keeps.** A database, files, or the browser's own storage.
- **What it needs from outside.** Other services, keys, sign-ins.

Agree on what comes along when it is not everything.

## 2. Put it in

Make the studio (`studios`, `create`), then replace the template's `web/` with a copy of the front end, without its `node_modules`, `.git` and `.env`. In `studio.json` point `web` at its page, such as `"web": "site/index.html"`, and take out the template's `widgets`. The page becomes the one screen, with its own styles.

- **Plain HTML, or a project whose page names its script** (`<script type="module" src="/src/main.tsx">`): it is bundled as it is, with TypeScript, JSX and CSS. Install its packages in its own folder, with `--ignore-scripts`; that downloads code, so name the packages first if there are new ones.
- **Vue, Svelte, Sass, Tailwind or other steps of its own bundler:** build it there, and point `web` at the built `dist/index.html`. Say in `AGENTS.md` that a change needs the build.
- **Pages made by a server:** there is no front end to keep. Rebuild the page as screens with the look of the old one, and say so before you start.

## 3. Move the back end

- Each address becomes a route of the same method and path: `ctx.routes.get("/api/items/:id", ({ params }) => …)`. The page's `fetch("/api/items/3")` then works unchanged. A route gives JSON or a text; `{ status, body }` gives another status.
- Put the server's rules in plain functions, with a test for each that matters.
- A query to its database becomes one with `ctx.db`. SQLite is the only one: change `serial`, `now()`, arrays and dates to what it has. Bring the old data over once, from an export or a copy of the file, and compare the number of rows of each table.
- What the page kept in `localStorage` is gone when the screen closes: keep it with a route.
- Calls to other services move from the page into a route. A key is a `secret` in `settings`, which the person fills in: never copy one out of `.env`.
- Its sign-in goes: only the person is here. Say so, and leave out what only strangers needed, such as rate limits.
- What the server does on a timer goes in `ctx.every`, and its queues become `ctx.jobs`.

## 4. What a screen cannot do

`studios` with action `errors` names most of these after a build.

- Nothing loads from the network: keep copies of fonts, pictures and scripts beside the page, if their licence allows it.
- `onclick="…"` in the HTML does nothing: use `addEventListener`.
- It is one page. A router must keep its place after the `#` or in `history.pushState(place, "")` without an address, not in the path. In memory alone, the back button of the person's mouse does nothing: see "Back and forward" in the main guide.
- No live connections: `ctx.events.emit(…)` in the Core part, and `workstation.events.on(…)` in the page, where `workstation` is what a studio's screens are given.
- No upload: take a path on this computer.

## 5. Make it an app

Moved as it is, it still feels like a website in a window. Its look stays, unless the person wants another, but go through "Quick, and an app rather than a website" in the main guide:

- Take out what only a site needs: the landing page, the header with the logo and links, the footer, cookie and sign-up notices, loading screens.
- Its server no longer starts a program for each request. A server in another language becomes one process that stays and answers, or better, routes in the Core part.
- A click that loaded a page now changes a part of this one, and keeps the old until the new is there.

## 6. Connect it to Workstation

This is why it is worth moving, so do at least the first:

- A tool for what an agent could do in it, with `action` where the person does it too. Both change the same database; the page hears of it with `workstation.events.on((type) => type === "data" && draw())`.
- `workstation.select({ label, detail })` for what is open or selected, which goes along when the person points at a part.
- `ctx.models.decide` and `ctx.models.ask` where the site had rules that guess, or none.

Then go on with step 5 of the main guide, "Try it". Do each thing the old site did, and list what you left out.

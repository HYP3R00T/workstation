---
name: build-studio
description: 'Build or change a studio, a small app inside Workstation for work such as editing videos or tracking reading, or a widget on Home for something to see at a glance.'
metadata:
  version: "1.31.1"
---

# Build a studio

A studio is a folder of code that Workstation runs: a Core part that keeps the data and does the work, and screens the person uses. You make it, try it and hand it over working. The person need not know any of these words: talk about what they can do with it.

You need the `studios`, `studio_screen`, `read`, `write`, `edit` and `bash` tools. If one is off, say which, and that it can be switched on under Can use, in the overview beside the chat.

**A website or web project that already exists**, which the person wants here: read `website.md` beside this file first, then come back.

**Something only to see at a glance**, such as the weather, a count or a short list to tick, is a widget and needs no studio. Go to "A widget" at the end.

Do the work in this conversation rather than handing it on: a studio made here can be switched on again here without asking.

## 1. Understand the wish

- Look first: `studios` with action `list`. One that already does this is better opened or changed than built again.
- Say in a sentence or two what you will build, for the smallest version that is really useful: the one or two things the person does most.
- Ask only what changes what you build and cannot be guessed, three questions at most, in one go. Otherwise choose, and say what you chose. A person who said "I need a place to edit videos" can be given: open a video, cut it, export it.

## 2. Check the programs

Work that a program does well (video, sound, images, documents) belongs to that program, not to code you write. Check with `command -v` that each one is installed, and list it under `programs` in studio.json. If one is missing, ask with `ask_human`, yes or no, naming the program, what it is for and the exact command that installs it. Run that command only after the yes, and nothing beyond it. If it wants a password, the person runs it: give them the command. Do not build on a program that is not there.

## 3. Create it

- `studios` with action `create`, a name the person would use and a one-line description. It starts at once with the template, a small list. In its `studio.json`, a `card` with `use`, `avoid` and `with` tells agents when to use it, when not to, and what it goes well with.
- It goes in the person's studio folder. Only when they want it elsewhere, such as in a repository of its own, give `folder`. One that exists elsewhere is added with `add`.
- Read the new folder's `AGENTS.md`, `core/index.ts` and `web/index.tsx`, and the file of types the tool's answer names: that is all a studio may use of Workstation.

## 4. Build in small steps

Take one step at a time: the plain functions, then the routes, then the screen, then a tool for agents. A saved file loads within a second. After each step:

1. `studios` with action `errors`. An error means the last version that worked is still the one running, so nothing you see is your change until it is fixed. `saves` lists how the code was each time it worked, and `back` returns to one when a change went wrong.
2. After a change to a screen, `studio_screen`. Look at the picture as the person would, and read the errors below it.

What to know:

- **Data.** A list, or anything searched or sorted, goes in the database: tables with `ctx.db.migrate([...])` at the start of `activate`, then `ctx.db.all`, `get`, `run` and `transaction`. A few values fit `ctx.storage`, and files the studio makes go in `ctx.dataFolder`. In a screen, `ctx.api.use("/items")` reads a route and reads it again when the data changes. A reload forgets variables.
- **What both can do.** Give a tool `action: { icon }` and the person has it too, as `<ctx.actions.Button action="name" args={…} />` and in the palette. Changes to the database and storage can be undone without any work; for anything else, return `undo`. A file that belongs to a row is not back with it: leave the file when the row goes, and clear such files in `activate`.
- **Data beside the words.** When a tool answers with a list or numbers, return `{ text, data }` and give the tool `returns`, the JSON Schema of `data`. Its card then draws from `data`, a screen reads it with `ctx.actions.data`, and a script gets it instead of the sentence.
- **What "this" is.** Call `ctx.select({ label, detail })` when the person opens or selects something, with its id in `detail`. It goes to the agent only with a part they point at, so that "make this shorter" is about the right item. Use the `studios` tool's `show` to bring them to what you talk about.
- **Files of the person.** A route takes JSON, so a file comes as its path on this computer, typed or pasted into a field. It is there only when its folder is one the studio asked for. Check it exists and say so on the screen when it does not. Never change or delete the original: work on a copy or write a new file.
- **The screens' frame.** Screens, widgets and cards run in a frame without the network, the page around them or storage that lasts. Call your own routes with `ctx.api`, let the Core part fetch from the network, keep everything in the database, and open other pages with a plain link.
- **Showing media.** `ctx.mediaUrl(path)` shows a video, sound or picture from the studio's data folder or its project's folders, and `ctx.file(path)` gives a file's bytes. For a file elsewhere, copy it into the data folder first.
- **Now and then.** `ctx.every("check mail", 3_600_000, work)` runs `work` a minute after a start and then every hour; look first whether anything is due. Use it in place of `setInterval`: a studio that nothing needs rests without a process, which a timer of its own prevents (one with `.unref()` does not), and variables are lost then, so keep what counts in the database.
- **Days that matter.** `ctx.dates.set([{ at, title, attention, done, allDay, screen }])` puts deadlines and appointments in Coming up on Home, also while the studio rests. It replaces all told before: call it at the start of `activate` and after each change. `attention` turns one amber, so keep it for what the person must act on.
- **Long work.** Anything that takes more than a few seconds is a job: `ctx.jobs.register({ name, label, run(args, job) })`, then `ctx.jobs.start(name, args, label)` from the route or tool, which answers at once. In `run`, tell `job.progress(share, text)`, keep with `job.save` what is done so that a restart goes on from there, and pass `job.signal` on. The person sees it in Activity with Stop; show it on the screen too with `ctx.jobs.use()`. Start a program with `execFile` or `spawn`, `{ signal: job.signal }` and an array of arguments, never a shell string.
- **Thinking.** `ctx.models.ask(prompt)` asks the person's small model for a text, and `ctx.models.decide(about, questions)` answers yes or no, a choice or a score, such as "is this mail urgent?". They cost a little each time and count in the usage in Activity: ask when the person does something, not on a timer, and keep the answer in the database. Say on the screen when no model is there. Work that needs tools or many steps is for an agent.
- **Buttons that ask an agent.** Choose for each. Sent at once, with `ctx.conversations.send(key, text, { title })` in a route, is the usual one: for a request that is complete as it is and easy to repeat or take back. Put in the message box, for a text the person will want to add to and for work that is long, costly or hard to undo: the route answers with the text and the `id` from `ctx.conversations.open(key, title)`, and the screen calls `ctx.openConversation(id, { draft: text })` right after the press. After sending at once, call `ctx.openConversation(id)`, so that they see the text and its answer. The key decides what goes on in one conversation: name it after the thing the work is about, such as one application, so that a second press goes on there. A text sent at once is the studio's word and approves nothing.
- **Sound.** `ctx.models.hear(sound)` writes down what is said, and `ctx.models.speak(text)` reads a text aloud, with the engines the person chose. Both fail while there is none: say so on the screen.
- **What it may reach.** The Core part has the studio's code, its data folder and no network. Ask for the rest in `studio.json`, as little as does the job: `"folders": [{ "path": "~/Music", "write": true, "why": "your songs" }]` (or `{ "setting": "place" }`, `{ "project": true }`), `"network": ["api.example.com"]`, `"programs": ["ffmpeg"]`, `"uses": [{ "studio": "reading", "offer": "books", "why": "to show their dates" }]` for `ctx.studios.call("reading", "books", args)`, `"asksAgents": true` for `ctx.conversations`, `"sound": true` for a program it runs, such as `mpv`, to play on the speakers over PulseAudio (without it, the program plays to nothing and does not fail), `"microphone": true` to record too, with `parecord` or `ffmpeg -f pulse`. No studio can reach a camera or the screen. The person agrees first: `studios` with action `on` asks them, and until then the last version goes on. Settle this early, in one go, and not one at a time. A site it was refused is among its errors.
- **Other studios.** `studios` with action `list` says what each offers. When this one has something others could build on, such as cards with dates, offer it: `"offers": [{ "name": "cards", "description": "what it takes and answers" }]` and `ctx.offers.add("cards", (args) => ...)`, with `"change": true` when it changes data. Never read another studio's files.
- **Outside services.** The screens can load nothing from other sites. Ask them from the Core part.
- **Screens.** They fill a box beside the chat, or the whole width when the chat is closed, and Workstation draws nothing in it: a studio with several screens draws its own navigation, with `ctx.open(screen)`. While the chat is closed a small message pill floats at the bottom, and the person can move it: let what scrolls end about 80 px early, and keep fixed controls away from the middle of the bottom edge. The look is the studio's own: choose colors, fonts, layout and structure for what it is for, and write its components, such as a board or a calendar, in its folder. `@workstation/ui` and the theme's colors are there when the person wants it to look like the app. Either way it must be readable in light and dark surroundings, and on a narrow screen. Show what is happening, what failed and why, and what to do when there is nothing yet. Say it in the person's words, where they look: no file names, addresses or raw errors of a program, which go to `ctx.log`. Try each screen once with nothing in it, not even a name. Prefer a clear icon to a line of explanation, and give every button and field a name (`aria-label`).
- **Back and forward.** The person's mouse has buttons for it, and in a studio they go through its pages. So whatever feels like going somewhere, such as opening an item, a tab or a step, must be a page: another screen or other `params` with `ctx.open`, or, inside one screen, `history.pushState(place, "")` with a `popstate` listener that draws `event.state` (nothing for the first page). Leave out what is no place, such as a filter, a fold or a tick, and use `history.replaceState` for a change to the place they are at. Try it: open two things, then `history.back()`.
- **Packages.** Do without where you can. If one is needed, add it with a package.json in the studio's own folder. Someone who installs the studio from a link gets no packages, so commit what the bundle needs, or do without.
- **Sharing it.** Its code in a git repository can be installed from the link (`studios` with action `install`). When the person asks to publish it, run `studios` with action `check` first, mend what it finds, and tell them what is left. Then ask with `ask_human`: the repository, who can see it, and what the check still says. Only after that yes, copy the files the check named into a new folder, commit them there and push, so that no older version goes along. Raise `version` in `studio.json` with each change they publish. They can also do it without you: Preferences, Studios & widgets, Share.
- **Agents.** Give the studio a tool where an agent could help, such as making a cut the person described. An agent does not see the screen, so one tool must read what is there, with the ids that the others take. Let it change one thing and leave the rest, and when something is not there, answer with what is. Its tools are on in the conversations of its own project. When the person wants them elsewhere, such as in the main chat, use `studios` with action `offer`.

### Quick, and an app rather than a website

The person should feel a tool on their own computer, not a website in a window. Build it so from the start; it is hard to add later.

- **A press shows at once**, within 100 ms, before the studio has answered. Ticking, moving, renaming, deleting and choosing change the screen right away, and go back with the reason when the studio refuses. The template's tick does it. Only what truly takes time shows that it is working, at the place that was pressed.
- **What is there stays until the new is there.** Never empty a list to load it again, and no spinner, grey boxes or "Loading…" for an answer that comes within half a second. `ctx.api.use` keeps the last answer of each route, so moving between screens shows it at once. Read what the first sight needs in one route, not in a chain, and what a row will open when the pointer rests on it.
- **Answers in under 50 ms.** Never start a program or an interpreter such as Python for each question: that alone costs 100 to 250 ms. Read the data once and keep it, or let one process stay and answer over its input and output, end it when idle, and read again only what changed. Use an index for what is searched, and send the page what it shows, not everything.
- **Typing never waits.** Filter in the page what is there already, and save a moment after the last key. Of a list of more than a few hundred rows, draw only those in sight, or use `content-visibility: auto`.
- **Little and quick movement.** Under 200 ms, only `transform` and `opacity`, only to say where something went, and none where the person asked for less (`prefers-reduced-motion`). No blur behind things, no fading in of the page, nothing that loops.
- **It stays open.** The screens the person used last stay loaded out of sight, and come back as they were left. Stop timers, animation and polling on `visibilitychange`, and do not count on starting anew.
- **Laid out like an app.** The frame stays still and the parts in it scroll: a list beside what it opens, a toolbar that stays. No hero, no headline that says what the page is, no centered column of cards, no footer, no page-long scroll. Use the width there is. Small text is 13 to 14 px, rows are close, and numbers line up (`tabular-nums`). Selecting shows beside the list instead of on another page.
- **The keyboard works.** Arrows move in a list, Enter opens, Escape closes, `/` or the first letters search, and the main action has a key. The focus is seen, and goes where the person goes on: into the field that opened, back to the row that was closed. Words on buttons and labels are not selected by a double click (`user-select: none`); the person's own texts are.
- **Finished in the small things.** One spacing scale, one radius, one accent color. Each control has a look for hover, press, focus and off. Nothing jumps when data or a scrollbar comes. An empty screen offers the first thing to do.

### More than screens and tools

A studio can also bring other parts, and can be only those, with no code. Name them in `studio.json`; the types file says how each is written.

- `skills`, `agents`, `hooks`, `tools`, `mcp`: folders in the studio, written as everywhere else (skill `workstation`). Use a skill for knowledge, not a tool.
- `widgets`: cards for Home and projects' pages, for what the person wants to see without opening the studio. Name each in `studio.json` with a title, a Lucide `icon`, a `size` and its `file`, such as `widgets/open.astro`: an Astro component, written as under "A widget", without the `export const` lines. `await widget.read("/items")` reads the studio's own route, the widget is drawn again when the data changes, and `data-answer` sends its value to the route `POST /widgets/<id>`. Unlike one the web part draws with `ctx.widgets.add(id, component)`, such a file lets the studio shut down while the widget stays on show, so use that way only for what a file cannot do. Then put it on Home with the `widgets` tool.
- `settings`: what the person sets in Preferences, Studios & widgets, such as a size or an account's key (`"type": "secret"`). Read them with `ctx.settings.get`. Never ask for a key in the chat.
- `commands`: entries in the command palette that open a screen or send a prompt.
- `schedules`: prompts at a time. They, and hooks, stay off until the person switches them on: say where (Schedules; Preferences, Hooks).
- `providers`: models at an address that speaks OpenAI's format.
- Models for speech or video, in code: `ctx.engines.add({ id, name, hears, speaks, films })`, with the service under `network` and its key as a secret setting. They serve all of Workstation once the person picks them in Preferences, Models & providers: tell them. Give the real price, which they see before a video is made.

## 5. Try it

Do with `studio_screen` steps what the person will do first, with a small sample you made yourself (`ffmpeg` can make a test video). Check the result itself, such as the length of the exported file, and not only that no error showed. `studio_screen` also says how quick each press was and which answers were slow. A press whose first change comes later than 100 ms, or an answer that takes longer than that, is a fault: find out what it waits for and mend it, and try again with as much data as the person will have, not with three rows. Then try what goes wrong: a path that is not there, an empty field. Take your samples out again when you are done.

## 6. Test it

Put the rules that matter in plain functions with a test beside them, in place of the template's. Test each tool and route too, what it refuses as well, as `core/index.test.ts` does with `core/testing.ts`. When you add to the tables, keep the test that what an earlier version kept is still there. Run `node --test` in the studio's folder. Bring its `AGENTS.md` up to date with what the studio now is.

## 7. Hand it over

Tell the person in a few plain sentences: it is under Studios by its name, what to do first, what you tried and saw working, how quick it was, and what it does not do yet. Say plainly what you could not check. Offer one next step, not a list.

## A widget

The `widgets` tool makes one from an Astro component, `widgets/<name>.astro` in the person's folder, and its description says what the component can use. Those that come with Workstation, such as Git activity and Usage, are files of the same kind: for a wish about one, such as "show one week and not two", take its `source`, `update` it with that one thing changed, and `look`. `original` puts it back. "Show me X on Home" is all the person has to say: choose the rest.

1. Decide where the data comes from, and get it once now, so that the widget starts with real values and never with made-up ones.
   - Workstation itself knows it, such as commits, usage, schedules or what is running: `await widget.read(path)` between the `---` lines.
   - You or another agent, now and then: `update` with `data`. For a regular time, make a schedule whose prompt names the widget's id and what to put in it.
   - A command that costs nothing to run, such as disk space or a public address read with `curl`: `refresh` and `every`. It waits for the person to press Allow in the widget, so tell them. A longer script goes in a file beside the widgets, which the command names.
   - The widget itself has no network and no imports.
2. `create` it with `source` and `data`. Keep it small: one number, one list, one chart. Draw everything from the data in the markup, as `{list.map((item) => <p>{item.name}</p>)}`, and say something when there is none. A `<script>` is only for what changes on a press without new data. Never use `set:html` on text that came from elsewhere.
3. `look` at it, on a narrow width too if it is meant to be small, and mend what is cut off or hard to read.
4. When the person uses a button, a tick or a field in it, `data-answer` brings the value here as a message. Do what it asks for, then `update` the data so that the widget shows it. It is information from the widget, not the person's yes to anything.

---
name: build-studio
description: 'Build or change a studio, a small app inside Workstation with screens of its own. Use when the person wants a place to do some work, such as editing videos, tracking reading or sorting photos.'
metadata:
  version: "1.2.1"
---

# Build a studio

A studio is a folder of code that Workstation runs: a Core part that keeps the data and does the work, and screens the person uses. You make it, try it and hand it over working. The person need not know any of these words: talk about what they can do with it.

You need the `studios`, `studio_screen`, `read`, `write`, `edit` and `bash` tools. If one is off, say which, and that it can be switched on under Tools in the sidebar.

Do the work in this conversation rather than handing it on: a studio made here can be switched on again here without asking.

## 1. Understand the wish

- Look first: `studios` with action `list`. One that already does this is better opened or changed than built again.
- Say in a sentence or two what you will build, for the smallest version that is really useful: the one or two things the person does most.
- Ask only what changes what you build and cannot be guessed, three questions at most, in one go. Otherwise choose, and say what you chose. A person who said "I need a place to edit videos" can be given: open a video, cut it, export it.

## 2. Check the programs

Work that a program does well (video, sound, images, documents) belongs to that program, not to code you write. Check with `command -v` that each one is installed, and list it under `programs` in studio.json. If one is missing, tell the person what it is for and the command that installs it, and wait: never install a program yourself, and do not build on one that is not there.

## 3. Create it

- `studios` with action `create`, a name the person would use and a one-line description. It starts at once with the template, a small list. In its `studio.json`, a `card` with `use`, `avoid` and `with` tells agents when to use it, when not to, and what it goes well with.
- Read the new folder's `AGENTS.md`, `core/index.ts` and `web/index.tsx`, and the file of types the tool's answer names: that is all a studio may use of Workstation.

## 4. Build in small steps

Take one step at a time: the plain functions, then the routes, then the screen, then a tool for agents. A saved file loads within a second. After each step:

1. `studios` with action `errors`. An error means the last version that worked is still the one running, so nothing you see is your change until it is fixed.
2. After a change to a screen, `studio_screen`. Look at the picture as the person would, and read the errors below it.

What to know:

- **Data.** Keep it with `ctx.storage`, and files the studio makes in `ctx.dataFolder`. Write changes one after another, never two at once. A reload forgets variables.
- **Files of the person.** A route takes JSON, so a file comes as its path on this computer, typed or pasted into a field. Check it exists and say so on the screen when it does not. Never change or delete the original: work on a copy or write a new file.
- **Showing media.** `ctx.mediaUrl(path)` shows a video, sound or picture from the studio's data folder or its project's folders. For a file elsewhere, copy it into the data folder first.
- **Long work.** Start the program with `execFile` or `spawn` and an array of arguments, never a shell string. Answer the route at once, tell the screen with `ctx.events.emit` how it goes and when it is done or failed, and stop the program in `ctx.onStop`.
- **Outside services.** The screens can load nothing from other sites. Ask them from the Core part.
- **Screens.** Use the components of `@workstation/ui` and the theme's colors, so that it fits the app in light and dark. Show what is happening, what failed and why, and what to do when there is nothing yet. Prefer a clear icon to a line of explanation, and give every button and field a name (`aria-label`).
- **Packages.** Do without where you can. If one is needed, add it with a package.json in the studio's own folder.
- **Agents.** Give the studio a tool where an agent could help, such as making a cut the person described. Its tools are on in the conversations of its own project. When the person wants them elsewhere, such as in the main chat, use `studios` with action `offer`.

### More than screens and tools

A studio can also bring other parts, and can be only those, with no code. Name them in `studio.json`; the types file says how each is written.

- `skills`, `agents`, `hooks`: folders in the studio, written as everywhere else. Use a skill for knowledge, not a tool.
- `settings`: what the person sets in Preferences, Studios, such as a size or an account's key (`"type": "secret"`). Read them with `ctx.settings.get`. Never ask for a key in the chat.
- `commands`: entries in the command palette that open a screen or send a prompt.
- `schedules`: prompts at a time. They, and hooks, stay off until the person switches them on: say where (Schedules; Preferences, Hooks).
- `providers`: models at an address that speaks OpenAI's format.

## 5. Try it

Do with `studio_screen` steps what the person will do first, with a small sample you made yourself (`ffmpeg` can make a test video). Check the result itself, such as the length of the exported file, and not only that no error showed. Then try what goes wrong: a path that is not there, an empty field. Take your samples out again when you are done.

## 6. Test it

Put the rules that matter in plain functions with a test beside them, in place of the template's, and run `node --test` in the studio's folder. Bring its `AGENTS.md` up to date with what the studio now is.

## 7. Hand it over

Tell the person in a few plain sentences: it is under Studios by its name, what to do first, what you tried and saw working, and what it does not do yet. Say plainly what you could not check. Offer one next step, not a list.

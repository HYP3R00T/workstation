---
title: How widgets work
description: Where widgets come from, who draws them, how they are laid out, and how a file becomes one.
order: 15
---

How to use it: [Widgets](../build/widgets.md). This page is about how it is made.

A widget is a card on Home or on a project's page. All are shown in the same way, whoever made them: `packages/protocol/src/apps/widgets.ts` describes one, and `apps/web/src/features/apps/widgets` keeps the list and draws the frame.

- **Files** in the `widgets/` folder of the owner's. Workstation puts its own there too, such as Usage and Git activity, so an agent changes those as it changes one it wrote, without touching Workstation's code: see [One file](#one-file).
- **A studio's** are named in its `studio.json`: a file in its folder ([A studio's file](#a-studios-file)), or drawn by its web part with `ctx.widgets.add(id, component)`.

A widget has an id that says where it is from (`own/usage`, `reading/queue`), a title, a Lucide icon and a size: its width in twelfths of the page, and the rows of 84 pixels it may be high. It draws only its content; the frame with the title is drawn around it, and one that fails says so in its own card. A widget from a file may be idle, as Working now is while nothing works, and then takes no place; it goes on in the background, so that it can come back.

A widget its web part draws reads the studio's own routes with `ctx.api`, or a few of Workstation's with `ctx.workstation.get`, which only reads (`frame-paths.ts` lists them).

## Where they sit

A page that holds widgets is a surface: `home`, or `project:` and a project's ID. Its layout is an ordered list of widgets, each with its size. Each goes, in that order, to the highest place it fits (`features/apps/widgets/pack.ts`), so cards of different heights stand close together and a small one fills a gap; where two nearly end on one line, the shorter one grows by up to 60 pixels so that they do. A page narrower than 896 pixels has two columns, and one narrower than 576 has one. An order holds up where fixed places do not: when a widget comes, goes or is idle, or the page is another width, the rest close up.

**Height.** A card is as high as what it shows, up to the rows its widget names; more than that scrolls inside it. So an empty one is a line, and a list is not cut off while there is room. The page of a file says how high its content is. Its frame always has the most it may take and the card cuts off what stays empty, because a page that takes the height of its frame would otherwise never shrink: such a page has all its rows. So does one a studio's web part draws. Pulling the corner down or up, or an agent's `height`, gives a card a height of its own (`fixed` in the layout), and a button on it while arranging takes that back. The heights last seen are kept in the browser, so that a page opens with its cards in place.

Core keeps the layouts of all surfaces in `settings/surfaces.json` in the owner's folder and tells every open page of a change on the app's stream, so they are the same in each browser and an agent can arrange them too. A surface nobody arranged is as `START_LAYOUTS` in the protocol says. Every widget there is can be put on any surface, once on each. One whose studio is off keeps its place for when it is back.

**Customize**, on Home **Arrange widgets** in its menu, arranges them: drag a widget, pull its corner, take it off, or add one. The list to add from is in groups: from your studios, from Workstation, made for you, and a way to ask Athena for another. The keys do the same on the one in focus: arrows move it, Shift and arrows resize it, Delete takes it off.

## One file

`widgets/disk.astro` is the widget `own/disk`: an [Astro](https://astro.build) component, with what the widget is as plain values among its first lines. A studio is a program with a folder, a build and tools; most wishes for Home are one number or a short list, and those need no more than this file.

```astro
---
export const title = "Disk space";
export const icon = "hard-drive";
export const size = [4, 2];
const { studios } = await widget.read("/api/studios");
---
{studios.length === 0 ? <p class="muted">No studio is on.</p> : studios.map(({ name }) => <p>{name}</p>)}
<style>p { margin: 0 }</style>
```

- **What it is:** `title`, `icon`, `size`, `conversation`, `refresh` and `every`. Core reads them from the text without running it (`base/shared/widget-source.ts`), so each is a plain value on one line.
- **Where it runs.** On a site Astro runs a component on the server. Here all of it runs in the widget's own frame, so an agent's code needs no yes, and what it reads stays in there. It is drawn whole, and again when something it read or its data changed, or a minute went by; a field someone is typing in is left alone until they leave it. A `<script>` runs after each drawing.
- **Compiling** (`apps/widgets/compiler.ts`) is done by Astro's own compiler, and its small runtime is packed with each widget: about 60 KB. Astro as a whole, with its server and routes, is not used. It happens in a program of its own that ends when it is done, for the widgets a page shows, all at once; Core keeps the results while it runs. Starting Core compiles nothing.
- **What does not work:** imports, components for the browser (`client:*`), and a `<script>` with attributes. The widget then says so in its own card, and the agent is told when it writes it.
- **Data** is apart from the file, in `widgets/disk.json`. Core follows the folder, so whatever writes the file changes what the widget shows: an agent with its tool, a scheduled one, a script. The component has it as `widget.data`.
- **A command** can make the data instead (`refresh`, and `every` in minutes). Core runs it while a page is open, and takes what it writes, JSON or text. It runs as the owner, so it waits for their yes in the widget, given to the command and the files it names exactly as they are; a change in any asks again. The yes is kept on this computer, not in the owner's folder, so a copied folder starts nothing.
- **An answer** goes back with `data-answer` on an element, or `widget.answer(value)` in a script: a button, a tick, a field. Core sends it to the conversation the file names. It is marked as information from a studio, not as the owner's word, because the page's own code decides what it says; and the app takes one only while the owner is really pressing something there.
- **Workstation's own data** is read with `await widget.read(path)`, and a change of it draws the widget again: the same few routes a studio may read (`frame-paths.ts` lists them), and only read. The app follows the workspace as it changes, and the rest once a minute while the page is seen.
- **Icons** come with `await widget.icon(name)`, as markup for `set:html`: a Lucide icon by its name, or a project's own, also an emoji. The app draws it, as the page can load nothing. A project's colour is `var(--project-blue)` and the like.
- **A link** opens with `data-open` on an element, or `widget.open(address)`, on a press: a place in the app (`#/c/12`), or a web address that stands whole in what the widget was given. It cannot open one it put together, so what it reads cannot leave in an address.

`widget.ago`, `widget.idle` and a few styles, such as those of a list's rows, save each file from writing the same again; `apps/widgets/page.ts` has them all.

The page runs apart, as HTML cards in the chat do: a frame with an origin of its own, no network, no session and no way into the app. It gets the theme's colours as CSS variables and simple styles for text, tables and controls. When its code fails, the error stands in its own card.

### Workstation's own

Home starts with three: Coming up, Gone quiet and Where the week went. What the status bar, the list of projects or Needs you already shows is not among them, and can be added.

Coming up draws the next seven days from `/api/agenda` (`agent/builtins/schedule/agenda.ts`): the runs of schedules, one a day for what repeats, those of today that are over, and the days a studio told of with `ctx.dates.set`. Core keeps those in the studio's data folder, so they are known while the studio rests. Amber is a run that failed today or a date its studio marked. Any widget may read this list, so a studio puts nothing in a title that another may not know.

Where the week went shares out the time agents worked, from the activity log. Gone quiet names projects without a word for three days, and is idle while there are none.

Usage draws the tokens of the last 14 days from `/api/usage/days`, which counts what this Workstation spent, on Claude Code and on pi alike, cached tokens included. A day before Workstation first counted is left empty. How much of a plan is used is what the provider says, for every app that uses it. Projects are listed with the ones that need the owner first, then those at work, then by their last message.

They are in `apps/core/src/apps/widgets/shipped`, and Core copies them to the owner's folder when it starts. `widgets/.shipped` there holds the mark of each text it wrote. A file that still has that mark is brought up to date with a new Workstation; a changed one is kept. **Customize** then shows the way back to the original on that widget, in colour when a newer one has come, and the tool has it as the action `original`. The text that was there is kept beside it as `<name>.changed.astro`. One the owner deleted stays away. Changes are not merged: a merge of two pages by lines is right too seldom, and an agent that is asked can read both.

Widgets were HTML files until Workstation 0.2. Core no longer reads those and leaves them where they are, because the version before, to which an update can go back, does.

## A studio's file

A widget in `studio.json` with a `file`, such as `widgets/open.astro`, is the same kind of component, compiled and shown in the same way (`apps/studios/build/widget-files.ts`). What it is stands in `studio.json`. `widget.read("/items")` reads the studio's own route, and one that starts with `/api/` reads Workstation. An answer goes to the studio's route `POST /widgets/<id>`, not to a conversation. It takes no command and no data file: its studio has both.

It costs less than one the web part draws. That one says every five minutes that someone looks, so a widget on Home would keep its studio's process for as long as Home shows. This one reads when it opens and when the studio says that its data changed, and otherwise lets it rest.

## In a project and in the chat

A project's Overview ends with its own surface, and a widget there is told which project it is on (`widget.project`, `projectId` for a studio's), so the Git ones show that project's work. The `widgets` tool with the action `show` draws a widget in the conversation; it is the same widget, live, and not a copy of what it said then.

## Agents

One tool, `widgets`, does all of it: list, create, source, update, original, place, remove, delete, show and look. It is a rarely used tool, which `abilities` loads. A new widget goes on Home unless the agent says otherwise, because that is what people ask for. `look` opens the page in a browser of its own, as `studio_screen` does, and gives a picture of the widget alone. An agent cannot allow a widget's command.

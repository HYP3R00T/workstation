# Widgets

A widget is a card on Home. All are shown in the same way, whoever made them: `packages/protocol/src/widgets.ts` describes one, and `apps/web/src/features/widgets` keeps the list and draws the frame.

- **The app's own**, such as Usage, are described in the protocol, so that Core can name them to an agent, and drawn in `features/home/app-widgets.tsx`.
- **A studio's** are named in its `studio.json` and drawn by its web part with `ctx.widgets.add(id, component)`. The three Git widgets are the shipped studio `studios/git`, the first of the app's own cards to be moved there.

A widget has an id that says where it is from (`app/usage`, `git/pulls`), a title, a Lucide icon and a size: its width in twelfths of the page and its height in rows. It draws only its content; the frame with the title is drawn around it, and one that fails says so in its own card. A widget may be idle, as Working now is while nothing works, and then takes no place.

A studio's widget reads the studio's own routes with `ctx.api`, or Workstation's with `ctx.workstation.get`, which only reads.

## Where they sit

A page that holds widgets is a surface: `home`, or `project:` and a project's ID. Its layout is an ordered list of widgets, each with its size. They flow through a grid of twelve columns in that order, and a smaller one fills a gap it fits; a narrow page has one column. An order holds up where fixed places do not: when a widget comes, goes or is idle, or the page is another width, the rest close up.

Core keeps the layouts of all surfaces in `settings/surfaces.json` in the owner's folder and tells every open page of a change on the app's stream, so they are the same in each browser and an agent can arrange them too. A surface nobody arranged is as `START_LAYOUTS` in the protocol says. Every widget there is can be put on any surface, once on each. One whose studio is off keeps its place for when it is back.

**Customize** arranges them: drag a widget, pull its corner, take it off, or add one. The keys do the same on the one in focus: arrows move it, Shift and arrows resize it, Delete takes it off.

# Widgets

A widget is a card on Home. All are shown in the same way, whoever made them: `packages/protocol/src/widgets.ts` describes one, and `apps/web/src/features/widgets` keeps the list and draws the frame.

- **The app's own**, such as Usage, are described in the protocol, so that Core can name them to an agent, and drawn in `features/home/app-widgets.tsx`.
- **A studio's** are named in its `studio.json` and drawn by its web part with `ctx.widgets.add(id, component)`. The three Git widgets are the shipped studio `studios/git`, the first of the app's own cards to be moved there.

A widget has an id that says where it is from (`app/usage`, `git/pulls`), a title, a Lucide icon and a size: its width in twelfths of the page and its height in rows. It draws only its content; the frame with the title is drawn around it, and one that fails says so in its own card. A widget may be idle, as Working now is while nothing works, and then takes no place.

A studio's widget reads the studio's own routes with `ctx.api`, or Workstation's with `ctx.workstation.get`, which only reads.

---
title: Widgets
description: Small cards on Home and on a project's page, each made of one file.
group: Build
order: 3
---

## Have one made

> Put a card on Home that shows how much disk space is left.

It appears on Home. **Arrange widgets**, in Home's menu, lets you drag it, change its size, take it off or add another. A project's page has widgets too.

Workstation brings a few of its own, such as what is coming up, what went quiet and where the week went.

## The file

Widgets are in `~/Workstation/widgets`. Each is an [Astro](https://astro.build) component with its title, icon and size among the first lines. This one names the studios that are on:

```astro
---
export const title = "Studios";
export const icon = "layout-grid";
export const size = [4, 2];
const { studios } = await widget.read("/api/studios");
const on = studios.filter(({ enabled }) => enabled);
---

{on.length === 0
  ? <p class="muted">No studio is on.</p>
  : on.map(({ name }) => <p>{name}</p>)}

<style>
  p { margin: 0 }
</style>
```

- `size` is the width in twelfths of the page, and the most rows it may be high.
- `icon` is the name of a [Lucide](https://lucide.dev/icons) icon.
- `widget.read` reads Workstation's own data, and only reads.
- Imports and components that run in the browser (`client:*`) do not work.

## Give it data

A file with the same name and the ending `.json` beside it is the widget's data. The component has it as `widget.data`. Whatever writes that file changes what you see: an agent, a schedule or a script.

A widget can name a command that makes the data, with `refresh`, and how often in minutes, with `every`. The command waits for your yes in the widget.

## Let it answer

A button with `data-answer` sends a message to the conversation that the widget names:

```astro
<button data-answer={JSON.stringify("done")}>I watered the plants</button>
```

## Change one of Workstation's

They are ordinary files in the same folder, so change them or ask for it. One you changed is left alone by updates. The way back to the original is under Arrange widgets.

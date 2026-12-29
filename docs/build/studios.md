---
title: Studios
description: A screen of your own for one kind of work, with an agent beside it.
order: 2
---

A studio is a folder with a screen for you and tools for your agents. It can look and work any way you like. A few that people make: a board for a launch, a place to cut videos, a reading list, a cash book.

## Have one made

> Make me a studio for my receipts. I drop in photos, and it sorts them by month.

The agent asks what it needs to know. It starts from a small studio that already works and changes it with you, one step at a time. You see each step on the screen.

No studio comes with Workstation. Each one is made by you and your agents, or added from someone who shares theirs.

## Work in it

The studio opens beside the chat of its project. Close the chat, and a small message box floats over the studio instead.

- **What you can press, the agent can do.** A button that is a tool works the same for both of you.
- **Point at anything** on the screen and say what should change.
- **Undo** with `Ctrl+Z`, also what an agent did.

## Switch one on

A studio that an agent makes with you runs at once, with nothing but its own files. As soon as it asks for more, and for any studio that comes from elsewhere, your yes is needed. Beside its switch, in **Preferences, Studios & widgets**, you see what it asks for: folders, websites, programs, sound. Your yes is to exactly that. When a new version asks for more, the old one goes on running until you agree.

A studio runs in a box of its own. It reaches its own files and what you allowed, and nothing else.

## What is in the folder

Studios are in `~/Workstation/studio`. A change is noticed within seconds, and the studio loads again. If the new code fails, the version that works keeps running.

| File | What it is |
| --- | --- |
| `studio.json` | Its name, its parts and what it asks for |
| `core/index.ts` | Tools, data and longer jobs |
| `web/index.tsx` | Screens, and cards for the chat |
| `AGENTS.md` | How an agent should change this studio |

A tool with an `action` is a button as well:

```ts
ctx.tools.register<{ text: string }>({
  name: "add_item",
  label: "Add an item",
  description: "Adds an item to the list the person sees in this studio.",
  parameters: {
    type: "object",
    properties: { text: { type: "string" } },
    required: ["text"],
  },
  action: { icon: "plus" },
  run: ({ text }) => {
    addItem(ctx.db, text);
    return "Added.";
  },
});
```

A studio can also bring widgets, skills, agents, tools, hooks, settings, commands and schedules. Each is named in `studio.json`.

## Go back

Each time a studio loads without an error, its code is kept. **Earlier versions**, in the studio's menu in Preferences, brings one back. Your data stays as it is.

Its data is in `~/Workstation/data`, apart from the code. The same menu saves it as one file.

## Remove one

**Remove**, in the studio's menu in Preferences, takes it off the list. Its files, data and conversations stay: a studio from a link is put aside, and any other is back when you add its folder again.

## Share it, or add one

**Share** shows exactly which files would leave, and warns of keys, addresses and personal folders in them. Put the files in a git repository, and others can add the studio from its link.

To add one, paste the link in Preferences, or give it to an agent. You see what it brings and what it asks for before any of it runs. Read the code of one you do not trust, or have an agent read it.

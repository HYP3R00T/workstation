# Documentation

One set of pages for everybody: people read them on [the website](https://workstation.hyperoot.dev/docs/), agents read them here.

| Folder    | What is in it                                             | On the website |
| --------- | --------------------------------------------------------- | -------------- |
| `start`   | Installing, the first steps, choosing a model             | Yes            |
| `use`     | Working with agents from day to day                       | Yes            |
| `build`   | Skills, tools, hooks, widgets, studios of one's own       | Yes            |
| `look-up` | Commands, settings, folders, safety, limits               | Yes            |
| `develop` | How Workstation is built, for whoever changes it          | Yes            |
| `designs` | Plans, open questions, and the reasons behind what is there | No           |
| `assets`  | Pictures the pages use                                    | With the page  |

**The pages on the website say what Workstation does today.** Change them in the same commit as the code. `designs` is background: a page there may be ahead of the code or behind it. When a design is built, what it does goes into the other folders.

Each fact stands once. The first four folders say what something does, and `develop` how it is made, with a link where the two meet.

## Add a page

A Markdown file in its folder, with this at its start. The title is not repeated under it.

```markdown
---
title: Backups
description: Everything in one file, by hand or every day.
order: 6
---
```

- `order` is its place in the folder.
- Link to other pages as files: `[Models](../start/models.md#pictures)`. The website turns these into addresses. `tests/docs.test.ts` checks where they lead.
- `mise run dev:website` shows it.

## For agents elsewhere

The website gives every page as Markdown too, at its address with `.md` for the last `/`: `/docs/start/install.md`. **Copy page** copies that. [`/llms.txt`](https://workstation.hyperoot.dev/llms.txt) lists all pages with their descriptions. Both are made from the same files, so there is nothing to keep up to date, and hidden folders are in neither.

## Folders of the website

[`website/src/lib/groups.ts`](../website/src/lib/groups.ts) has the folders in the order of the menu, each with its name and a line on it, and `HIDDEN`, those that are not shown. A new folder must be in one of the two, or the website does not build. Hidden pages can still be read by everyone in the public repository.

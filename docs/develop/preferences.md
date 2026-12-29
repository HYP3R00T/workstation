---
title: Where a setting goes
description: The pages of Preferences, what each program changes there, and where to put a new setting.
order: 18
---

How to use it: [Preferences](../look-up/preferences.md). This page is about how it is made.

Where a setting is, and why there.

## The groups

| Group                         | What is in it                                                                                                                  |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| **App**                       | The app you look at: Appearance, Behaviour, Shortcuts                                                                          |
| **This computer**             | What runs there: System, Connect a device, Models & providers, Conversations, the Abilities, Athena, Studios & widgets, and each project's page |
| **Abilities**, in it          | Plugins, Skills, Agents, MCPs, Hooks, Tools, Secrets, in this order ([Abilities](abilities.md))                                |
| **Projects**, in it           | A page for each project, which goes over the computer's                                                                        |
| **About**, outside and last   | What Workstation is, its credits and licences. Nothing is set there                                                            |

`PREFERENCE_TABS` in `packages/protocol/src/settings/tabs.ts` declares the pages and their groups, and the header of each page says where it is, as in This computer / Abilities / Skills (`Crumbs.tsx`).

- **App is not a computer's.** How the app looks and behaves belongs to who looks at it. The name "This browser" said how it was stored, not what it was for.
- **Projects are inside the computer,** because their folders are on it.
- **The devices that are signed in are under Connect a device,** beside what lets one in.
- **Version and updates are under System,** since each computer has its own. About is the product and is the same on all of them.

## One program decides

Models & providers starts with what agents run on, Claude Code or pi. The rest of that page follows it, and so do the pages under Abilities: only what does something there is shown ([the rule](abilities.md#the-rule)). A setting names its program in its declaration (`runsOn`).

| Page               | On Claude Code                                                                   | On pi                                             |
| ------------------ | -------------------------------------------------------------------------------- | ------------------------------------------------- |
| Models & providers | The program, its accounts, how much of the plan is used                          | Accounts and models, spending                     |
| Skills, Agents     | The same on both: by where they lie, those of plugins without a switch           | The same                                          |
| MCPs               | Claude Code's, those of plugins, the owner's files                               | The owner's files, those of plugins, the services |
| Hooks              | A list of Claude Code's own                                                      | Workstation's, with switches and tries            |
| Tools              | Claude Code's four groups, then what Workstation adds, folded                    | One list, web tools and code mode                 |

## A project's page

The same three parts as the computer: **General** (name, folders, studios, commands, safety), **Conversations** (what new ones start with, context, workers, instructions, memory) and **Abilities**. What the project has not set follows the computer and says so, as in "Computer (On)".

- A project's own connection takes the place of the computer's for the same service ([MCP servers](abilities.md#mcp-servers)).
- The model of the project's Lead is not here. It is changed in the Lead's own chat, as the work asks for it.

## Adding a setting

Ask what it is about, not where it is kept. How the app acts for the person looking goes to App; what the computer does goes to its page; what one project does differently goes to that project. Then give it that `tab` in its declaration: the search and the command palette find it by itself. An old address of a page that moved lands on the new one (`MOVED` in `features/apps/navigation/places.ts`).

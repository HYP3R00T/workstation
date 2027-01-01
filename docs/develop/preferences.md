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

## Both programs in one place

Models & providers has a section for each place models come from: the providers, which answer through pi, and other programs on this computer, which is Claude Code now. It and the pages under Abilities show what there is for both ([the rule](abilities.md#the-rule)). What counts on one alone has a badge that says so. A setting names its program in its declaration (`runsOn`).

| Page               | For both                                            | With the name of one                                                  |
| ------------------ | --------------------------------------------------- | --------------------------------------------------------------------- |
| Models & providers | Spending, models for other work, pictures, sound    | Claude Code's program, accounts and plan, under Other programs        |
| Skills, Agents     | All, those of plugins without a switch              | Nothing                                                               |
| MCPs               | The owner's files, the services                     | Claude Code's own servers; those of plugins, apart for each program   |
| Hooks              | Nothing                                             | Workstation's, with switches and tries; a list of Claude Code's own   |
| Tools              | One list, web search                                | Code mode                                                             |

## A project's page

The same three parts as the computer: **General** (name, folders, studios, commands, safety), **Conversations** (what new ones start with, context, workers, instructions, memory) and **Abilities**. What the project has not set follows the computer and says so, as in "Computer (On)".

- A project's own connection takes the place of the computer's for the same service ([MCP servers](abilities.md#mcp-servers)).
- The model of the project's Lead is not here. It is changed in the Lead's own chat, as the work asks for it.

## Adding a setting

Ask what it is about, not where it is kept. How the app acts for the person looking goes to App; what the computer does goes to its page; what one project does differently goes to that project. Then give it that `tab` in its declaration: the search and the command palette find it by itself. An old address of a page that moved lands on the new one (`MOVED` in `features/apps/navigation/places.ts`).

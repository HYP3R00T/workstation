---
title: What fits your wish
description: 'Skill, tool, hook, widget or studio: how to tell which one you need.'
group: Build
order: 1
---

You do not have to know this. Say what you want, and the agent picks the kind that fits. It helps when you read or change what was made.

## Choose

| You want | Make | It is |
| --- | --- | --- |
| Agents to do something your way | A [skill](/docs/skills/) | A page of instructions |
| Someone with a role and fewer tools | An [agent](/docs/agents/) | A page that says who they are |
| A thing that gives an answer or does one job | A [tool](/docs/tools/) | A short script |
| Something to happen every single time | A [hook](/docs/hooks/) | A rule at a fixed moment |
| A number or a short list on Home | A [widget](/docs/widgets/) | One file |
| A screen to work in | A [studio](/docs/studios/) | A folder of code |
| A service such as Notion or Gmail | A [connection](/docs/connections/) | A server's address |

A note is words, and an agent may forget them. A hook always happens. If it must never go wrong, use a hook.

## Ask for it

> Make a skill for our weekly report. Look at the last three to see how I write them.

The agent writes the file, tries it, and shows you. Words count at once. What runs as a program waits for your yes to exactly that file, and again when the file changes.

## For everything or for one project

| Place | Where it counts |
| --- | --- |
| `~/Workstation/<kind>/` | Every project |
| `.agents/<kind>/` in a project's folder | That project, for everyone who has the repository |

`<kind>` is `skills`, `agents`, `tools`, `hooks` or `mcp`. When two have the same name, the project's is used.

## Switch things on and off

Skills, agents, tools and hooks have a switch for the computer, one for each project and one for each conversation. The nearest one wins. Each kind has a page of its own in **Preferences**.

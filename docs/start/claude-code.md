---
title: On Claude Code
description: What stays the same and what is different in a conversation that runs on the Claude Code of this computer.
order: 4
---

A conversation runs on one of two programs: the Claude Code you installed yourself, or pi, which comes with Workstation. Its model decides which: with a model of Claude Code's it is Claude Code, with any other it is pi. So one project can use Claude and another something else, at the same time. [Models](models.md) says how to choose. This page says what the choice changes.

What the program does well by itself is left to it. Workstation adds the rest, so most of this documentation holds for both. Where a page does not, it says so.

## The same on both

- Athena, the Leads and their workers, each with a conversation you can open
- Projects, conversations, notes and search
- Questions, the Inbox and every yes that only you can give
- The [fence](../look-up/safety.md) round the commands that agents run
- Schedules, studios, widgets, mock-ups and backups
- Your skills, agents, tools and secrets, and your own MCP servers
- Helpers an agent starts on the side: each has a conversation you can open, its own model on either program, and your limits on number, time and tokens
- The list of changes, and undoing them

## What differs

| | Claude Code | pi |
| --- | --- | --- |
| Models | Claude, with the sign-in Claude Code has | Those of every provider you connect |
| Files, commands and the web | Claude Code's own tools | Workstation's tools |
| [Hooks](../build/hooks.md) | The files in `~/Workstation/hooks`, and Claude Code's own | The files in `~/Workstation/hooks` |
| [Connections](../build/connections.md) | Services that are ready to connect, and your own servers. Besides: Claude Code's servers and your Claude account's connectors | Services that are ready to connect, and your own servers |
| Skills | Run as skills of Claude Code | Their text goes along with your message |
| Plugins | All of a plugin | All but its hooks. Its MCP servers wait for your yes |
| Long conversations | Claude Code summarizes by itself. You can give it a limit | Workstation summarizes. You choose the limit, and when |
| Thinking | Low or more | Can be off, if the model allows it |
| [Limits](../use/usage.md) | A share of your plan for work without you. Dollars only where a key pays | Dollars per day and month, and a share of a subscription |

## Changing in the middle of a conversation

Pick a model of the other program, and the conversation goes on there from your next message. The new one is told in short what the other did, never the whole of a long conversation, so changing costs few tokens. It can look up the rest. An answer that is being written ends on the program it began on.

## What still needs a provider

Claude Code draws no pictures. For [pictures](models.md#pictures) agents use a provider that you connected, also in a conversation on Claude Code. That provider counts it apart from your Claude plan. [Sound and video](../look-up/sound.md) use the engines you set up in Workstation.

## Settings for one program

Preferences has everything in one place. What counts on one program alone says so beside its name, such as **pi only**. Without Claude Code on this computer there is only pi, and what is for Claude Code is left out.

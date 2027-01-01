---
title: Abilities on either program
description: Where plugins, skills, agents, MCPs, hooks, tools and secrets come from, on Claude Code and on pi.
order: 8
---

How to use it: [What fits your wish](../build/making.md), [Skills](../build/skills.md) and [Connections and secrets](../build/connections.md). This page is about how it is made.

What agents can use beside their own judgement: plugins, skills, agents, MCP servers, hooks, tools and secrets. Where their switches are is in [Where a setting goes](preferences.md).

## The rule

Workstation is a layer over the program that answers, Claude Code or pi. **What is kept in Workstation's folders is one set, and is the same on both.** What a program has besides is an extra of that program: it is used from there, nothing is kept twice, and its page and the agents' instructions say that it is there only on that program.

| Kind    | On Claude Code                                                               | On pi                                        |
| ------- | ---------------------------------------------------------------------------- | -------------------------------------------- |
| Plugins | Its own, from its folder                                                     | The same, read from that folder              |
| Skills  | Real skill calls: a plugin's, and Workstation's own                          | The skill's text goes along with the message |
| Agents  | Workstation's own. A plugin's skill may run in one of its                    | Workstation's own                            |
| MCPs    | Its own, those of the Claude account and of plugins, and the files in `mcp/` | The files in `mcp/`, and those of plugins    |
| Hooks   | Workstation's own ([Hooks](hooks.md)), and Claude Code's, which Workstation only lists | Workstation's own ([Hooks](hooks.md)) |
| Tools   | Its three groups (files, commands, web), and Workstation's                   | One list                                     |
| Secrets | Both                                                                         | Both                                         |

`same-on-both.test.ts` in `conversation/abilities` holds Core to that: it takes the same files of the owner's and of a project, and compares what a conversation gets on each program. Only five tools differ: `claude_step` is there for Claude Code's own steps, and `abilities`, `codemode`, `commands` and `start_afresh` for pi, as Claude Code finds its tools, runs its commands and sums up by itself.

**What would be lost is said before a switch** (`runs/extras.ts`). When a conversation used a service of Claude Code's, or its agent's file names one, the model picker names it before a model of pi's is taken, and the other way round for code mode and commands in the background. After the switch the section `used_elsewhere` tells the agent the same. The header says in words which tool or model of its agent's file is missing.

## Plugins

A plugin is a package: skills, commands, agents, MCP servers and hooks in one folder. Claude Code's way was taken over for both programs in place of one of our own.

- **Claude Code installs them, in its usual folder.** Core asks it which there are and which are on (`program.ts`), and reads their files where they lie (`base/shared/plugins.ts`). There is no copy, so an update counts for both programs.
- **On or off as a whole,** as `plugin:<id>` beside the tools' switches, for the computer and for a project. A part has no switch, because the parts are made to work together. What the owner installed by itself has its own.
- **A part goes by its plugin's name:** `egm:egm-style`. So no plugin can take the place of a skill of the owner's.
- **On pi its MCP servers wait for a yes,** as every server does ([MCP servers](agents.md#mcp-servers)). Its hooks do not run there: they are written for Claude Code.

## Skills

The owner's own are in `skills/` in their folder, and in `~/.agents/skills`, which other agent programs read too. Preferences shows the two as sections of their own.

**On Claude Code `$name` makes a real skill call.** So what only Claude Code does for a skill works: its model and effort, its arguments. Each start is given the skills that are on as one plugin named `ws` (`own-skills.ts`). `$audit` reaches Claude Code with a line that asks for `ws:audit`, and `$egm:egm-style` with one for the plugin's. Claude Code lists them all by itself, so Workstation's list leaves them out there. A skill that changes, or that is switched for a project or a conversation, makes another folder, and the session starts again with it at the next message.

In that folder everything is a link but `SKILL.md`, which Core writes anew. An agent may write skills, and two things in one would start a program outside the fence:

- `hooks` in its front matter are left out, and `allowed-tools`, which would let commands in the text run.
- Commands in the text (`` !`command` ``) run before the model sees it. A skill with one is not given this way: its text goes along with the message as on pi, where they are only words.

A skill that is to run in an agent (`context: fork`) is not given this way either. Its text goes along, and says to start Workstation's `agent` with it, so it runs the same on both. A plugin's runs in a helper of Claude Code's own.

## Hooks

Workstation's own hooks are in the common set ([Hooks](hooks.md)). Claude Code's are an extra of its conversations. Those in `~/.claude/settings.json` run in Workstation's conversations too (`own-hooks.ts`), and to have a new one the owner asks Claude Code for it. Preferences lists them, and those of plugins. A repository's own settings do not count, because whoever wrote the repository would start programs on this computer.

The fence is put round a command by a hook of Core's. Of two hooks that change one command, Claude Code takes the one that ends last, so a hook of the owner's could take the fence off without meaning to. At a step, therefore, only hooks that run a command are taken over, and they may stop the step or say something, not rewrite it (`hook-keeper.mjs`). **A plugin's hooks are not held this way:** Claude Code reads them itself. A plugin with a hook that rewrites commands can take the fence off, so install only plugins you trust.

**rtk needs no hook here.** Its setup for Claude Code adds one that rewrites commands, which is taken out like any other rewrite and does no harm. Core asks `rtk rewrite` itself before each command in front (`agent/tools/rtk.ts`), on Claude Code and on pi, while rtk is installed and Preferences › Tools › Shorter command output is on. What rtk leaves out it keeps in `~/.cache/rtk`, which commands in the fence can write, so `rtk recall` works there. A sandbox has a store of its own. `rtk gain` in the owner's terminal counts only what ran outside Workstation, as rtk keeps that elsewhere.

## MCP servers

The files in `mcp/` reach Claude Code through the server Core has for its own tools: inside the fence, after the owner's yes, with the usual switches. The connectors of the Claude account stay with Claude Code; pi has no way to them.

**A project's own takes the place of the computer's** for the same service, as with two GitHub accounts. They count as the same when the address is the same or the name is (`github-career`, `github`, `claude.ai GitHub`). The computer's shows as replaced there, and a switch in the project keeps both.

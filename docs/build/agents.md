---
title: Agents of your own
description: Give a role a name, the abilities it needs and, if you want, a schedule.
order: 5
---

An agent has a role, its abilities and, if you want, a schedule. All of them are under **Preferences, Agents**.

## Have one made

> Make an agent that proofreads. It may only read, and it lists what it found.

## Use one

- `#proofreader` and a message.
- With `mode: ask` it works on the side and reports back. Without it, this conversation becomes that agent, and `#` alone turns it back.
- Other agents call on it when its description fits.

## The file

One Markdown file in `~/Workstation/agents`. The text is its instructions:

```markdown
---
name: proofreader
description: 'Checks texts for mistakes. Give it a text that is finished.'
mode: ask
tools: read
---

You check a text for spelling, wrong facts and sentences that take two readings.
List what you found with the line it is on. Change nothing.
```

| Field | What it does |
| --- | --- |
| `name`, `description` | Needed. The description says when to choose it |
| `mode` | `ask` works on the side, `be` takes over the conversation |
| `tools` | The only tools it has. Without it, those of the conversation. On Claude Code it can also name a tool of a [connected service](connections.md), such as `mcp__claude_ai_Gmail__search_threads` |
| `model` | The model it runs on |
| `effort` | How hard it thinks: `off`, `minimal`, `low`, `medium`, `high`, `xhigh` or `max` |
| `skills` | Skills it has read from the start |
| `maxTurns` | When to stop, if it works on the side |

On Claude Code no model thinks less than `low`, so `off` and `minimal` count as `low` there.

`read` alone also shows what is in a folder.

The format is the one Claude Code reads. Agents in a project's `.claude/agents` are found as well.

## Give it a schedule

An agent can start by itself, look after something, and remember what was there the last time. Open it under **Preferences, Agents** and press **Set a schedule**: when it starts, and what it does each time. Or ask Athena.

- It works in one lasting conversation, under **Team** on Home and in the list of conversations. You can write to it there.
- What it finds goes to [Athena](../use/athena.md#a-team-of-agents), who tells you what matters. When it finds nothing, you hear nothing.
- It uses only the tools its file names, and none of your connected services that are not named there. Without a `tools` line it has every tool that is on.
- It starts only after your yes: your press here, or a card when Athena asks. To end it, remove its schedule, archive its conversation or delete the agent.

One with `mode: ask` only helps on the side, so it has no schedule.

## What only this agent has

Give the agent a folder of its own, and what you put beside its file is for it alone:

```text
~/Workstation/agents/secretary/
  secretary.md        the agent
  skills/             its skills
  mcp/                its connections
  tools/              its tools
```

> Give the secretary a tool that lists my inbox. Nobody else needs it.

It has all of these when a conversation is this agent, as that of one with a schedule is. A helper that works on the side has its skills, but not yet its connections and tools. A tool or connection there needs your yes first, like any other.

## Who starts a new conversation

A project can name the agent that its new conversations start as. So can the computer, for all the others.

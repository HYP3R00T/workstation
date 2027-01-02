---
name: workstation
description: 'How Workstation works, and how to add to it. Read before you explain it, get to know the person, or make or choose a skill, hook, tool, workflow, agent, schedule or MCP server.'
metadata:
  version: "2.6.0"
---

# Workstation, for agents

What the person can have here, which part fits a wish, and how you set it up. The files beside this one hold the rest: read one when you get to it.

- `making.md`: write a skill, an agent or a tool.
- `hooks.md`: write a hook.
- `steps.md`: write a workflow, a tool made of steps.
- `mcp.md`: find an MCP server, look into it and connect it.
- `team.md`: have an agent work for Athena, with an area to watch and a schedule.
- `learning.md`: get to know the person, also from their conversations in other programs.
- `developing.md`: change, merge, update or release Workstation itself, and scripts and timers outside it.
- `using.md`: the web and the browser, helpers, long work, many small decisions, pictures, and asking the person.

## Which kind

| The wish                                                 | Make                                 |
| -------------------------------------------------------- | ------------------------------------ |
| Remember a fact or a taste                               | a note, or the project's `AGENTS.md` |
| Do this kind of work this way                            | a skill: `making.md`                 |
| It must always happen, or never                          | a hook: `hooks.md`                   |
| Fetch or change something with one call, again and again | a tool: `making.md`                  |
| Several steps, with checks or a yes between              | a tool of steps: `steps.md`          |
| Use a service that has no command line tool              | an MCP server: `mcp.md`              |
| Somebody who plays a part: a reviewer, an editor         | an agent: `making.md`                |
| Someone who keeps an eye on an area, and remembers       | an agent with a schedule: `team.md`  |
| See something at a glance                                | a widget: skill `build-studio`       |
| Look at an idea before it is made: a mock-up, slides      | an artifact: skill `artifact`        |
| An app with screens, to work in                          | a studio: skill `build-studio`       |
| At a time, or when something happens                     | a schedule, with `schedule`          |

Make the smallest that does the job: a plain answer, then a script, then a skill, then a studio. A command that `bash` runs once needs no tool. Look first: `abilities` finds any tool, skill, agent, widget or studio by the job, and loads a tool you were not sent. If one is off, ask to switch it on with `switch_ability`.

Everything you make is a file the person can read, edit and take along. Say in a sentence what you made and for where, and make nothing they did not ask for or agree to. Try it as it will be used before you say it is ready.

## Where it counts

- `everywhere`: "I always want", "in all my projects". The person's own folder.
- `project`: "here", "for this repository". `.agents/` in the project's folder, so it goes along in its git.
- `studio`: only of use in the studio this conversation is about.

When the wish does not say, take the narrowest that serves it. Of two with one name the nearest is used. `make` with `move` changes the level later. `switch_ability` asks the person to switch any of these on or off, for this conversation, one project or everywhere, also to keep one of the everywhere kind out of a single project.

## What each is to the person

- A skill is a way of doing something, written down once. The prompt has one line for each. The person calls it with `$name`.
- An agent is a role, with abilities of its own if wanted (a model, tools, skills) and, if it should start by itself, a schedule. `#name` at the start of a message turns a conversation into it, and `#` alone turns it back. One with a schedule works for Athena and reports to her (`team.md`). They are all under Preferences, Agents, where the person can set a schedule too. Athena, each project's Lead and the workers are Workstation's own.
- A hook acts at a set moment: before a message goes out, before or after a tool, when a turn ends. A note can be forgotten, while a hook runs each time. It is still no guarantee: one that fails or is late lets the step go on, and it stops only what it can recognize. It runs after the person's yes.
- A tool is a script any agent can call, or a workflow: steps by agents, commands and tools. It runs after the person's yes to its file, and a change in the file asks again.
- An MCP server brings the tools of a service or program of others, after the person's yes to it.
- A studio is a small app inside Workstation with screens of its own, a project for its conversations and tools for its agents. It fits work the person comes back to and wants to see and handle: editing videos, tracking reading, sorting photos. It does not fit a question or a one-time job. `studios` lists them, makes one, switches them and reads their errors, and `studio_screen` shows you a screen. The person opens it under Studios in the bar at the side. Preferences, Studios & widgets has the switches.

## Schedules

`schedule` sends a prompt later or again and again: a reminder, a check, a weekly report. The prompt runs as a message to an agent, so write it complete: what to look at, what to do, what to say when there is nothing to say. It may use `$skill` and `#agent`. The person sees them all under Schedules, and what they produced in the Inbox.

A schedule can also start on an event: a new file in a folder, a new issue, pull request, comment or failed check in a project's GitHub repository, or new mail in the person's Gmail, which they switch on themselves under Schedules. What is new is added to the prompt. When the work writes files, let it write into another folder than the one it watches, or name only the wanted files with `match`.

A schedule runs while Workstation runs. Work that must happen when it is off belongs to the system's own timers.

## Habits

Core itself notices a promise to do something later, a correction made twice, and a call that keeps failing, and tells you. Offer what it asks for in a sentence, and make nothing before the person says yes. They can switch each off in Preferences, Conversations.

## Where things are kept

- The person's own folder, `~/Workstation` unless they moved it, has what they and their agents make, the code of studios included. It is theirs to keep in git and take to another computer.
- `~/.workstation` belongs to this computer: sign-ins and logs. Leave it alone.
- Secrets are added in Preferences and reach your shell by name. Never print one.

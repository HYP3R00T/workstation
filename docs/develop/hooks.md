---
title: How hooks run
description: Which hook counts, the yes to its exact file, and what happens when one breaks.
order: 9
---

How to use it: [Hooks](../build/hooks.md). This page is about how it is made.

These are Workstation's own hooks, and they run on pi. Claude Code has hooks of its own, which are used there instead ([Abilities](abilities.md#hooks)).

A hook is a small file that acts at one fixed moment of a conversation, such as before a tool runs. A note tells an agent what to do and it may forget; a hook always happens.

The owner's own are in `hooks/` in their folder, a project's in `.agents/hooks/` of its folder, a studio's in the folder its `studio.json` names (they run in every conversation, a command in the studio's folder). Of two with one name the nearest runs: the project's, then the owner's, then a studio's. One that is off or not agreed to takes no other's place. Each is one Markdown file, and its file name is its name.

```markdown
---

description: Keeps my home address out of messages.
on: before-prompt
do: decision
then: ask
say: This holds your home address.
---

Does this message contain my home address, 12 Elm Street?
```

## Moments

| `on`                 | It may                 | Notes                                                                          |
| -------------------- | ---------------------- | ------------------------------------------------------------------------------ |
| `conversation-start` | add                    | With the first message                                                         |
| `before-prompt`      | add, change, stop, ask | Every message to a conversation, whoever sent it                               |
| `before-tool`        | add, change, stop, ask | `tools` names which ones. Added text goes with the result                      |
| `after-tool`         | add, change, stop      | `tools` too. A stop turns the result into an error                             |
| `turn-end`           | add                    | Added text sends the agent back, at most three times in a row. Not for helpers |
| `before-summary`     | stop                   | Not when the conversation would no longer fit                                  |
| `helper-start`       | add, change, stop, ask | The helper's task                                                              |
| `helper-finish`      | add                    | Goes with the report                                                           |
| `conversation-end`   | nothing                | When it is archived or deleted                                                 |

## Actions

- `do: text` adds the text under the fields.
- `do: command` runs it in bash, in the folder that holds `.agents` for a project's hook and in the conversation's folder for the owner's. It gets the step as JSON on its input: `event`, `conversation`, `folder`, and `text`, or `tool`, `arguments`, `result` and `failed`. What it prints is added. A JSON object can say more: `{"add": "", "change": "", "stop": "", "ask": ""}`, where `change` is the new text, or the new arguments before a tool. Exit code 2 stops the step, with what it wrote to its error output as the reason.
- `do: decision` asks a model the text as a yes or no question about the step. On a yes it does what `then` says (`add`, `stop` or `ask`) with the words in `say`. It costs one small call each time, so on a tool it must name the tools. The step's text goes to that model: to keep something from every provider, use a command.

`timeout` is in seconds: 10 unless set, 120 at most.

## A yes to exactly this

A hook runs only while its file is exactly what the owner switched on, on this computer. The yes covers the files its command names as well. A cloned repository or an agent can bring a hook, and neither can start one. A hook whose file changed stops running and shows as changed, and an agent cannot replace one that is on. The yeses are in the machine folder, so another computer asks again.

An agent cannot give the yes itself ([Safety](safety.md)). A hook that is on can do what an agent with a shell can.

Preferences, Hooks lists every hook with its file, its switch and its last runs, and tries one on a message or tool call from before; a try does nothing but show what the hook would say. A hook the owner edits there stays on, because what they save is what they agreed to.

Agents handle hooks with `make`: list, write, test, and ask for one to be switched on or off. The question shows the whole file, and the yes covers that version only. A helper cannot ask, so it says so in its report. An agent may test a command that is off only when it has a shell anyway. `hooks.md` in the built-in skill `workstation` tells it when a hook fits better than a note.

A hook can be on in one project only, or in all but one, with the switches tools and skills have ([Agents](agents.md)). They only narrow a yes or say where it counts: a hook agreed to for one project stays off everywhere else.

## When a hook breaks

It never holds up the work. A command that fails or takes too long is ended with everything it started, the step goes on without it, and its error is kept with its last runs. So a hook is a help and not a guarantee.

## How it is built

`agent/hooks/` in Core reads the files, keeps the yeses and runs one hook. `conversation/hooks/owner-hooks.ts` finds the ones for a moment and puts together what they want. The moments inside a run are Pi Durable's hook points, in `conversation/hooks/hook-points.ts`. What the hooks said about a call is kept with the call, so a call that waits for the owner's answer does not run them again when it wakes, also after a restart.

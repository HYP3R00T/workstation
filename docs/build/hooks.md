---
title: Hooks
description: A rule at a fixed moment. An agent may forget a note, but a hook always runs.
order: 7
---

> These run in every conversation, on [Claude Code and on pi](../start/claude-code.md). On Claude Code its own hooks run as well. Workstation lists them under Preferences, Hooks.

## Have one made

> Never let a message out that has my home address in it.

You see the whole file and switch it on. A hook runs only while its file is exactly what you agreed to.

## The file

One Markdown file in `~/Workstation/hooks`:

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

## When it runs

| `on` | The moment | It may |
| --- | --- | --- |
| `conversation-start` | The first message | add text |
| `before-prompt` | Every message | add, change, stop, ask |
| `before-tool` | Before a tool runs. `tools` names which | add, change, stop, ask |
| `after-tool` | After it | add, change, stop |
| `turn-end` | The answer is finished | add text, which sends the agent back |
| `before-summary` | Older messages are about to be summarized | stop |
| `helper-start`, `helper-finish` | A helper begins or ends | add; at the start also change, stop, ask |
| `conversation-end` | It is archived or deleted | only run |

On Claude Code two things have a limit:

- `after-tool` cannot change what the agent reads after it wrote or edited a file, or after a step that failed, other than a command. Your text then comes after the result and not in its place, and the hook's last runs say so.
- `before-summary` holds a summary up only while the conversation clearly has room, under three quarters of what the model can hold.

## What it does

- `do: text` adds the text of the file.
- `do: command` runs it in bash. It gets the step as JSON on its input. What it prints is added, and exit code 2 stops the step.
- `do: decision` asks a model a yes or no question. On a yes it does what `then` says, with the words in `say`.

A decision sends the text to a model. To keep something away from every provider, use a command.

## Try it

**Preferences, Hooks** tries a hook on a message or a step from before, without doing anything. It also shows the last runs.

A hook that fails or takes too long never holds up the work. The step goes on without it, and the error is kept. So a hook is a help and not a guarantee.

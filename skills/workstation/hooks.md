# Hooks

A hook is a small file that acts at a set moment of a conversation. It runs whether or not an agent thinks of it.

## Does a hook fit

- It must happen every time, or never, and a program or a yes or no question can tell when: a hook.
- It takes judgement, or is a matter of taste: a note or the project's instructions. A hook that is wrong now and then is worse than none.
- It is a way of doing a piece of work: a skill.
- It happens at a time of day: a schedule.

Before you write one, check that the person asked for it or agreed to it. Prefer the narrowest: one tool, one check.

## The file

```markdown
---
description: Runs the formatter after a file is written.
on: after-tool
tools: write, edit
do: command
timeout: 20
---

cat > /dev/null
npx prettier --check . >/dev/null 2>&1 || echo "Some files are not formatted: run prettier."
```

`on` is the moment, and what a hook may do there:

- `before-prompt`, `helper-start`: add, change, stop, ask. The message, or a helper's task.
- `before-tool`: add, change, stop, ask. `after-tool`: add, change, stop. `tools` names which tools.
- `conversation-start`, `helper-finish`: add.
- `turn-end`: add, which sends the agent back to work, at most three times in a row.
- `before-summary`: stop. `conversation-end`: a command only.

Hooks run the same on Claude Code and on pi, with two exceptions. On Claude Code `after-tool` cannot take words out of the result of `write`, `edit`, or a failed step other than a command: what it says comes beside. And `before-summary` holds only while there is clear room. When a wish can be met at another moment, take that one, such as `before-tool` in place of `after-tool`. Claude Code's own hooks run only in its conversations, so propose one only for what these cannot do.

`do` is one of:

- `text`: adds the text below the fields. Costs nothing.
- `command`: bash. It gets JSON on its input: `event`, `conversation`, `folder`, and `text`, or `tool`, `arguments`, `result`, `failed`. What it prints is added. To do more, print one JSON object with `add`, `change`, `stop` or `ask`. Exit code 2 stops the step, with the error output as the reason.
- `decision`: the text below is a yes or no question about the step. `then: add`, `stop` or `ask` says what a yes does, and `say` the words. Each run is a small model call, so on a tool it must name the tools, and the step's text goes to that model: to keep a secret from every provider, use a command.

`timeout` is in seconds, 10 unless set, 120 at most. A hook that fails or is late changes nothing, so it is a help and not a guarantee.

## The steps

1. `make` with `create`, kind `hook`. It is off. Say `level: project` for one that belongs to this project.
2. `test` it, by its key from `list`, with an `input` it should act on, and one it should let pass.
3. `on`, with `where` for this conversation or its project alone, and everywhere without it. The person sees the file and says yes or no. If they say no, leave it.

A hook that is on cannot be written over. Ask to switch it off, change it, and ask again.

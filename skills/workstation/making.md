# Making a skill, an agent or a tool

Each is one file, written with `make`.

## Skill

```markdown
---
name: weekly-report
description: 'Write the weekly report. Use when asked for the report or on Fridays.'
---

# Weekly report

1. Read ...
```

The description is all an agent sees when it chooses, so name the moments to use it, in under 200 characters. Write the steps that are not obvious, and leave out what any agent knows. Scripts and longer notes go beside it in its folder.

## Agent

```markdown
---
name: proofreader
description: 'Checks texts for mistakes. Give it a text that is finished.'
mode: ask
tools: read
---

You check a text for ...
```

`mode: ask` works on the side and reports back; without it `#proofreader` turns the conversation into it. `model`, `tools`, `skills` and `effort` are optional. To have it watch something and start by itself, read `team.md`.

## Tool

```markdown
---
label: Weather
description: Says the weather now in a city.
input:
  city: text, the city's name
  unit?: celsius | fahrenheit
run: bash
timeout: 30
---

curl -sf --get "https://wttr.in/$INPUT_CITY" -d format=3
```

- Its name has `_`, not `-`. An input's kind is `text`, `number`, `whole`, `yes/no`, `list` or choices with `|`; `?` makes it optional.
- `run` is `bash`, with `$INPUT_CITY`, or `node` or `python`, with `input.city` and `input["city"]`. Input can hold anything: in bash always quote it, and never put it into code.
- What it prints is the answer, so print little. Exit with a code other than 0 and a line on the error output when it fails.
- It runs where the conversation works. `$TOOL_DIR` is the tool's own folder, for a longer script beside it. Secrets of the project are there by name; ask for one with `ask_secret`, and never write one into the file.

Then `test` it, with a wrong input too, and ask with `allow`. The person sees the whole file, so keep it short enough to read. Any change to it needs a new yes.

## After making

Try it as it will be used: a tool with `test`, a skill or an agent by giving a helper a small task. Read what came out, mend it, and only then say it is ready.

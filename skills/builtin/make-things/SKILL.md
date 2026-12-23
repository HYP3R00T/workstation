---
name: make-things
description: 'Choose between a note, skill, hook, tool, workflow, persona, widget, studio or MCP server, and make one with the make tool. Read before you add any of these.'
metadata:
  version: "1.1.0"
---

# Making things

Everything here is a file the person can read, edit and take along. Make the smallest that does the job, say in a sentence what you made and for where, and make nothing they did not ask for or agree to.

## Which kind

| The wish                                                 | Make                                 |
| -------------------------------------------------------- | ------------------------------------ |
| Remember a fact or a taste                               | a note, or the project's `AGENTS.md` |
| Do this kind of work this way                            | a skill                              |
| It must always happen, or never                          | a hook: skill `hooks`                |
| Fetch or change something with one call, again and again | a tool                               |
| Several steps, with checks or a yes between              | a tool of steps: read `steps.md` here |
| Use a service that has no command line tool               | an MCP server: read `mcp.md` here    |
| Somebody who plays a part: a reviewer, an editor         | a persona                            |
| See something at a glance                                | a widget: skill `build-studio`       |
| An app with screens, to work in                          | a studio: skill `build-studio`       |
| At a time, or when something happens                     | `schedule`                           |

Look first: `abilities` finds what is there already. A command that `bash` runs once needs no tool.

## Where it counts

- `everywhere`: "I always want", "in all my projects". The person's own folder.
- `project`: "here", "for this repository". `.agents/` in the project's folder, so it goes along in its git.
- `studio`: only of use in the studio this conversation is about.

When the wish does not say, take the narrowest that serves it. Of two with one name the nearest is used. `make` with `move` changes the level later. To keep one of the everywhere kind out of a single project, ask with `switch_ability`.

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

## Persona

```markdown
---
name: proofreader
description: 'Checks texts for mistakes. Give it a text that is finished.'
mode: ask
tools: read
---

You check a text for ...
```

`mode: ask` works on the side and reports back; without it `#proofreader` turns the conversation into it. `model`, `tools`, `skills` and `effort` are optional.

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

Try it as it will be used: a tool with `test`, a skill or a persona by giving a helper a small task. Read what came out, mend it, and only then say it is ready.

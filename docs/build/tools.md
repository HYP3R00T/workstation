---
title: Tools
description: Short scripts that agents can call, and work in several steps.
order: 6
---

## Have one made

> Make a tool that tells me the weather in a city.

The agent writes it, tries it and shows you the whole file. It runs after your yes, and any change to it needs a new one.

## The file

A Markdown file in `~/Workstation/tools`: what goes in, and a script in bash, node or python.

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

- An input is `text`, `number`, `whole`, `yes/no`, `list`, or choices with `|` between them. A `?` makes it optional.
- In bash an input is `"$INPUT_CITY"`, always in quotes. In node and python it is `input.city` and `input["city"]`.
- What the script prints is the answer.
- It runs in the conversation's folder, inside the [fence](../look-up/safety.md). Saved secrets are there by their name.

## Use another computer

Add a computer you reach with ssh in **Preferences, Tools**, and agents can run heavy work there, such as a long build. You are asked each time, unless a project's settings name that computer.

The agent's folder is copied there, without `.git`, `.env` files and what `.gitignore` names. Only the files the agent asks for come back. There is no [fence](../look-up/safety.md#what-is-not-protected) on that computer, and the copies stay until you delete them.

## Work in several steps

With `run: steps` a tool is a chain: an agent writes, a check looks, you agree, a command publishes.

````markdown
---
description: Writes a post, checks it and publishes it after your yes.
input:
  topic: text, what it is about
run: steps
---

## draft

Write a post about {{topic}}, under 300 words.

## length
do: command
back: draft

n=$(printf %s "$STEP_DRAFT" | wc -w)
[ "$n" -lt 300 ] || { echo "$n words: make it shorter."; exit 1; }

## publish
do: publish_post
ask: Publish this post?
back: draft

{"title": "About {{topic}}", "text": "{{draft}}"}
````

- A step is done by an agent, by a `command`, or by another tool that you name with `do`.
- `{{draft}}` is what an earlier step gave.
- `back` sends the work back to a step when a check fails, at most three times unless `most` says otherwise.
- `ask` waits for your yes, for days if need be.

The chat shows a run as one card with its steps. After a restart it goes on where it was.

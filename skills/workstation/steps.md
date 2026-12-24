# A tool made of steps

For work of several parts that is done again and again: a draft, a check, a yes from the person, a publication. It is a tool as any other, called once and shown as one run. Steps go one after the other. For one step, write a plain tool; for work that differs each time, a skill.

````markdown
---
description: Writes a post, checks it and publishes it after the person's yes.
input:
  topic: text, what it is about
run: steps
---

## draft
as: writer

Write a post about {{topic}}, under 300 words.

## length
do: command
back: draft

n=$(printf %s "$STEP_DRAFT" | wc -w)
[ "$n" -lt 300 ] || { echo "$n words: make it shorter."; exit 1; }

## review
back: draft
most: 2

Is this post true, and clear to somebody new?

{{draft}}

## publish
do: publish_post
ask: Publish this post?
back: draft

{"title": "About {{topic}}", "text": "{{draft}}"}
````

A step is `## name`, its fields, an empty line and its text. Headings inside a text use `###`.

- `do` is `agent` (without it too), `command`, or the name of a tool: one made here, a studio's, a server's or Workstation's own. The steps use the tools of the conversation that calls it, so what is off there is off here.
- An agent sees only the text of its step, so say all it needs. `as` names a persona; `model` and `effort` are optional. What it answers is what the step gives.
- A command runs in the project's folder, and its output is what it gives. `timeout` is in seconds.
- A tool's text is its input as JSON.

## Handing on

`{{topic}}` is an input and `{{draft}}` what an earlier step gave. When that is JSON, `{{facts.title}}` is a part of it: ask the agent for JSON and name the fields. A command has them as `"$INPUT_TOPIC"` and `"$STEP_DRAFT"`, always in quotes. Long results belong in a file: have the step write it and give its path.

## Checking

`back` makes a step a check. When a command or tool fails, or an agent ends with `Verdict: back`, the work goes back to the step it names, with what the check said, and all from there runs again. The agent there gets its earlier answer and that; a command has it as `$FEEDBACK`. After `most` times, 3 without it, the run stops. Prefer a command as the check where one can tell.

## The person

`ask` puts the question on a card, with what the step is about to do, and waits, for days if need be. With `back` they can write what to change instead. Put it before anything that cannot be undone, reaches other people or costs money.

After a restart the run goes on where it was. A command or tool that was cut off may have done its work, so the person is asked; with `repeat: yes` it just runs again.

`test` checks the file. To try it, ask with `allow`, then call it with something small. Somebody who wants it at a time gets a `schedule` whose prompt says to use it.

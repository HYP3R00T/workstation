---
title: Skills
description: Write down once how something is done, and every agent can do it that way.
order: 4
---

## Have one made

> Make a skill of how we just did the release, so that you do it the same way next time.

An agent sees only a skill's name and description until it needs the rest. So a hundred skills cost hardly more than five.

## Use one

An agent takes a skill by itself when the description fits. To be sure, name it: `$weekly-report`. You can name several.

## The file

A skill is a folder in `~/Workstation/skills` with a `SKILL.md` in it:

```markdown
---
name: weekly-report
description: 'Write the weekly report. Use when asked for the report or on Fridays.'
---

# Weekly report

1. Read what was finished since last Friday.
2. Start with what the client can see.
3. Name what is late, and why. One page at most.
```

The description decides when the skill is used, so say when, in under 200 characters. Write the steps that are not obvious and leave the rest out. Scripts, examples and longer notes go beside it in the folder.

Skills in `~/.agents/skills` are found too. Other agent programs read that folder as well. When a program adds skills there, or to the folders of Claude Code and Pi, Workstation tells you which: agents here can use them at once. In Preferences, Skills you can switch them off.

## Skills of plugins

Plugins you installed in Claude Code bring their skills along, on both programs. They go by the plugin's name first, as in `$plugin:skill`.

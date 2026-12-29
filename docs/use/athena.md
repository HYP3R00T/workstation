---
title: Athena, Leads and workers
description: Who does what, so that you know whom to ask.
order: 2
---

## Three roles

| Who | Looks after | Talk to them for |
| --- | --- | --- |
| **Athena** | Everything, above all projects | Anything: what to do next, why something fails, reminders, ideas, new projects |
| **A Lead** | One project | Any work in that project |
| **A worker** | One task | More detail on the task it is doing |

Athena and the Leads hand work on and never wait for it, so they always have time for you. Each worker has a conversation of its own. You can open it, read along and write in it.

You do not have to choose. Tell Athena anything and it goes to the right place. `Ctrl+I` opens her, and `Ctrl+J` puts her beside what is on screen.

## What to expect of Athena

- **You can be loose.** Dictate, mix several things in one message, say "that login thing". She looks in your projects, notes and past conversations before she asks.
- **"Why does it not work?"** She reads the files and logs herself and shows what she found. Fixing it goes to the project.
- **"What should I do now?"** She picks one thing, says why, and what can wait.
- **She brings things up.** A date that comes close, a contradiction in your notes, and now and then an idea: when you do the same by hand again, she offers a schedule, a skill or a studio for it. She builds none of it before your yes, and a no is remembered.

Too much or too little of it? Tell her, and she keeps to that.

## What they know

- **Athena** gets a short summary before every answer: your projects and their folders, what runs, what waits for you, your tasks.
- **A project's notes** are read by every agent in the project. Write there what should always hold.
- **Everything that was said** can be searched. Ask "what did we decide about the prices?", or search it yourself with `Ctrl+K`. **Search by meaning**, in **Preferences, Conversations**, also finds other words for the same thing. It gets one file of 30 MB, works on this computer, and reads English only.

Athena's own files are in `~/Workstation/coordinator`. Ask her to change how she talks or works, or edit them yourself.

## Reports are checked

When a worker says that it committed, pushed or tested something, Workstation looks whether that really ran. A claim that nothing shows goes back to the worker once. After that the Lead reads what is missing.

## Several at once

Workers of a project can have copies of the repository of their own, so that they do not get in each other's way. Their work is brought together on the branch `dev` when they finish. Switch on **Dev worktree** and then **Several at once** in the project's settings. You see both switches while agents run on pi.

Three workers answer at the same time, and the rest wait their turn. While agents run on pi you can choose another number in **Preferences, Conversations**.

## How far Athena may go

**Preferences, Athena, Admin mode** says what she may do with Workstation itself: nothing, look, organize, change settings, or everything. When something needs more, she asks you on a card. A yes there moves the mode up, and it stays so until you change it back.

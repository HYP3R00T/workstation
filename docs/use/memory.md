---
title: What agents remember
description: Facts, habits and corrections are kept in files you can read, change and take back.
order: 8
---

## Where it is kept

| File | Who reads it |
| --- | --- |
| `coordinator/notes.md` | Athena, always |
| `coordinator/topics/` | Athena, when a task needs it |
| `projects/<name>/notes.md` | Every agent in that project |
| `projects/<name>/lead.md` | The project's Lead |

All of them are in your folder. Ask Athena what she knows, have her change or drop a line, or edit the file.

What is private about you stays out of project files, and a project's notes are never put in its repository.

## Notes after a conversation

After a turn with Athena or a Lead, a small model looks for facts worth keeping. A new note counts at once and waits in the Inbox, where you keep or undo it.

## When you correct the same thing twice

The agent offers to make it stick: as a note, a [skill](../build/skills.md) or a [hook](../build/hooks.md). When you ask for the same kind of work in three conversations, you are offered to have something made of it, at most once a week.

## Reviews

Workstation can read past work every day or week and propose up to three changes to how agents work. Each comes as a card with the exact text. Nothing changes without your yes. Switch it on in **Preferences, Conversations**, or ask Athena for a review when you want one. She can also take a learned change back.

## What you said in other programs

You can ask an agent what you decided in Codex, or have Athena learn how you work from it. Agents can read what you wrote in **Codex**, **Claude Code**, **pi** and **Antigravity** on this computer, and what was answered. The first time, a card asks you. From then on each program has a switch in **Preferences, Tools**.

> Read what I said to Codex and Claude Code, and learn how I like to work.

Athena keeps few things of it, tells you what she learned, and you tell her what is wrong. When it is a lot, or should go on, she suggests an [agent with a schedule](athena.md#a-team-of-agents) that reads it.

They only read, and keys are hidden from them. What a tool printed is left out, and so are conversations that Workstation or a script started. In a project that runs in a sandbox, agents cannot do this.

Chats in the **Claude** app and in **ChatGPT** are on their servers. Ask there for a copy of your data and unpack it into `conversations/imports` in your folder.

## What it costs

Reading your conversations for this uses a small, cheap model. Choose which in **Preferences, Models & providers**. It counts in [your usage](usage.md) and stops at a spending limit.

## Tasks and parked ideas

Say "park this" and Athena keeps an idea for later. Home lists your tasks and ideas, and each morning a short brief orders what needs you. A suggested task becomes yours only when you press Add.

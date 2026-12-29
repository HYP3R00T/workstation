---
title: Models
description: Agents run on models of the providers you connect, or on the Claude Code on your computer.
group: Start
order: 3
---

## Two ways to run

One switch decides what all agents run on. It is at the top of **Preferences, Models & providers**, and in the status bar.

| | pi | Claude Code |
| --- | --- | --- |
| What it is | The agent program that comes with Workstation | The program you installed yourself |
| What you need | An account with one or more providers | Claude Code on this computer, signed in |
| Models | Those of every provider you connect | Those Claude Code offers |

You can switch at any time. Your conversations, projects and skills stay the same, and an answer that is running ends on the program it began on.

## Connect a provider

Open **Preferences, Models & providers** and choose one, such as Anthropic, OpenAI, Google, Mistral, DeepSeek, xAI, Groq or OpenRouter. Most take an API key, and some let you sign in with a subscription. Anthropic itself takes an API key only.

You can also add an address of your own that speaks OpenAI's format, such as a model that runs on this computer.

Keys stay on this computer, in a place that agents cannot read.

## Use Claude Code

Workstation starts the `claude` command that your terminal finds, with the sign-in it already has. It never asks for that sign-in, reads it or keeps it. If you are not signed in, run `claude` in a terminal first.

Its MCP servers, plugins and hooks come along. Your own memory, agents, skills and schedules come from Workstation. What else is different is in [On Claude Code](/docs/claude-code/).

## Choose a model

- **For everything:** Preferences, Conversations.
- **For one project:** its page in Preferences.
- **For one conversation:** the model's name in the message box, or `Ctrl+Alt+M`. It counts from your next message.

## The background model

Titles, short summaries and small decisions go to a small, cheap model. Choose which in Models & providers, or switch it off.

## Pictures

Agents can draw and change pictures once a provider with an image model is connected. With most providers each picture costs money, also when your agents run on Claude Code. With a ChatGPT sign-in it counts against that plan instead. Providers are connected while the switch is on pi, and stay connected when you change it.

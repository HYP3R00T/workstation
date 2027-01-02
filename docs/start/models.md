---
title: Models
description: Agents use the models of the providers you connect, and those of the Claude Code on your computer.
order: 3
---

## Where models come from

All models are in one list, and each conversation can have another one. They come from two places, which are the two parts of **Preferences, Models & providers**.

| | Providers | Claude Code |
| --- | --- | --- |
| What you need | An account with one or more of them | Claude Code on this computer, signed in |
| Models | Those of every provider you connect | Those Claude Code offers |
| The agent program that runs | pi, which comes with Workstation | Claude Code itself |

You can change the model of a conversation at any time, also from one to the other. It goes on where it was, and an answer that is running ends on the model it began with. A line in the chat shows where another model took over, and which one answered before.

## Connect a provider

Open **Preferences, Models & providers** and choose one, such as Anthropic, OpenAI, Google, Mistral, DeepSeek, xAI, Groq or OpenRouter. Most take an API key, and some let you sign in with a subscription. Anthropic itself takes an API key only.

You can also add an address of your own that speaks OpenAI's format, such as a model that runs on this computer.

Keys stay on this computer, in a place that agents cannot read.

## Use Claude Code

Workstation starts the `claude` command that your terminal finds, with the sign-in it already has. It never asks for that sign-in, reads it or keeps it. If you are not signed in, run `claude` in a terminal first.

Its MCP servers, plugins and hooks come along. Your own memory, agents, skills and schedules come from Workstation. What else is different is in [On Claude Code](claude-code.md).

## Choose a model

- **For all new conversations:** Preferences, Conversations.
- **For one project:** its page in Preferences. Its Lead uses it too, and the threads the Lead starts. The message box of a new conversation there shows it, and one you pick in the box wins for that conversation.
- **For one conversation:** the model's name in the message box, or `Ctrl+Alt+M`. It counts from your next message.

## The background model

Titles, short summaries and small decisions go to a small, cheap model. Choose which in Models & providers, or switch it off.

## Pictures

Agents can draw and change pictures once a provider with an image model is connected. With most providers each picture costs money, also in a conversation on Claude Code. With a ChatGPT sign-in it counts against that plan instead.

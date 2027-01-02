---
title: Connections and secrets
description: Let agents use your mail, calendar, repositories and other services, each with your yes.
order: 8
---

## Connect a service

Open **Preferences, MCPs**, or ask an agent:

> Connect my calendar, only for reading.

**Services.** Gmail, Google Calendar and Drive, GitHub, Slack, Notion, Linear, and Jira with Confluence are ready to connect. They start with the right to read only, unless you allow changes. Notion is the exception: it has one right for everything, so agents can also change things there. Google and Slack let in only apps they know, so there you register one of your own first.

**With Claude Code installed** the page also lists its own servers, the connectors of your Claude account and what its plugins bring. Switch them on or off and sign in to them there. To add one, press Connect and paste the install command that the service shows, such as `claude mcp add …`. These servers run outside the [fence](../look-up/safety.md), as they do in Claude Code itself, and only conversations [on Claude Code](../start/claude-code.md) have them.

For any other service an agent can look for its MCP server, find out who makes it and what it can reach, and show you before anything is added.

> **Often there is a simpler way.** Agents can use the command line programs on your computer, such as `gh` for GitHub. That needs no server.

## For everything or for one project

A connection for the computer counts everywhere. One for a project counts there, with a sign-in of its own. So two projects can use two different mail accounts. The project's takes the place of the computer's for the same service.

## The file

A server of your own is a file in `~/Workstation/mcp`. It works on both programs, inside the fence:

```json
{
  "description": "Errors of our apps, from Sentry.",
  "command": "npx",
  "args": ["-y", "@sentry/mcp-server@0.20.0"],
  "env": { "SENTRY_ACCESS_TOKEN": "${SENTRY_TOKEN}" }
}
```

Your yes is to this file and to the tools the server offers. When either changes, it waits for a new one. Name the exact version of a package, or another program can come in later.

## Secrets

Save a password or key under a name in **Preferences, Secrets**, or let an agent ask for it on a card. Commands and tools then have it by that name.

The value is taken out of everything an agent reads. A command can still use it, so give a key only the rights it needs, and only to the project that needs it.

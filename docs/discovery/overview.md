# Workstation overview

## What we're building

Workstation is a personal agentic workspace: one desktop app where agents do the work and you steer, review and approve it.

It has a small core and any number of "studios". The core holds your conversations and agents. A studio is an installable extension with its own web UI, for work where a chat is not enough: reviewing a video by timestamp, watching repositories and pull requests, reading a PDF with notes, tracking resumes and applications. Ordinary work such as email, scheduling or research needs only chat and tools. See [What is a studio?](what-is-a-studio.md).

The central idea is that what you do in a studio becomes structured input to the agent. Select a range, point at a timestamp or press approve, and the agent knows exactly what you meant. Chat and studio steer the same conversation, so there is one history and one state, not a chatbot bolted onto a dashboard.

## Why

Today the owner runs several agent "factories" (content, video, resumes, code) as separate setups, each with its own chat, dashboard and scripts. A decision made in one place has to be carried to another by hand.

Workstation puts them under one roof, so you can build, run, review and iterate in the same space without juggling a browser, a terminal and an agent window. The work needs the same resources either way, so putting it together should not cost more, and shared parts may cost less. Over time, the agent should be able to build a new studio that you then use.

## How it fits together

- **Shell:** a Tauri desktop app, Linux first.
- **Orchestrator:** Pi Durable runs conversations, long-running tasks and sub-agents.
- **Models:** an OpenAI subscription is the primary path.
- **Other agents:** Claude Code, Antigravity and others run as sub-agents through their own official CLIs. We translate what they report into one format of our own, and we never touch their login files.
- **Studios:** extensions with their own UI, tools and state.
- **Triggers:** schedules and events are available to whatever needs them. Nothing is proactive by default.

Eventually it runs inside the owner's own agent harness.

## Priorities and what is deferred

**The priority** is a desktop client, built first and working really well on one machine: a single space to sit down and work, whether studying, writing and publishing content, editing video, coding, or running proactive agents that watch your GitHub repositories.

**Not priorities now**, but not to be blocked by the design: a phone client or Android app, and running on several machines. A phone would likely be text conversations and notifications only, without studios. These are seeds of ideas, to be built if they turn out to be little trouble, and never ahead of the desktop client.

## Where we are

We are discussing and designing. There is no application code yet.

**Agreed**, by the owner or in the project chat:

- The workspace, studios and shared conversation described above.
- Tauri, Linux first, with no Electron. Windows and macOS only if there is demand.
- Pi Durable as the orchestrator.
- OpenAI as the primary subscription, other vendors through their official CLIs, one account per person.
- A normalized event format for sub-agent runs.
- Humans can approve, reject, request changes and lock.
- A curated GitHub dashboard rather than the GitHub site.

**Leaning or only suggested** (several of these came from ChatGPT and were never confirmed):

- Enforcing locks and permissions in code rather than by prompt, and keeping every revision.
- Keeping the core small and local-first.
- Proving the design with a few contrasting studios before opening it to others.
- Which libraries to use beyond Tauri and Pi.

**Still open:**

- Whether this stays a personal tool or becomes something others install.
- Which studio comes first.
- How approvals from another vendor's agent reach us in the middle of a run. This looks like the hardest problem.
- What a studio is allowed to do, and how it is isolated.
- How the background service works. The direction is agreed: it keeps working after the window closes, see [Runtime and background service](runtime-and-service.md).
- Whether video plays and scrubs smoothly in Tauri on Linux.
- What each provider's terms actually permit, including whether Pi gets ChatGPT plan usage.

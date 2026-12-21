# Projects and sessions

## The idea

Workstation is organised into projects, much like the Claude and ChatGPT desktop apps. This is not a new concept, and we want the same mechanism in our app.

A project holds conversations: either a single orchestrated one, as in Claude, or several. A conversation can use tools, call sub-agents, and use MCP servers and our own plugins.

Work in a project happens in two main ways.

## Conversation, with hand-offs to other agents

You talk to the agent and it gets the work done. It can hand certain tasks to other CLI agents, such as Claude Code, Codex CLI or Antigravity, which act as sub-agents.

They are only ever sub-agents. The orchestrator is ours, built on Pi Durable, and it watches them until they finish. See [Vendor CLI sub-agents](vendor-cli-subagents.md) and [Studio life cycle and sleep](studio-life-cycle-and-sleep.md).

We hand the work over instead of hacking our way in. Because we go through each vendor's official CLI, we are not working around how their subscriptions operate.

## Studios, for interactive work

Some work needs more than chat: giving precise input, responding to results, reviewing and keeping track. For that we need a studio, which is in effect its own web app. See [What is a studio?](what-is-a-studio.md).

Instead of living as a separate application, it is built into Workstation so it can integrate with projects. A project could control a studio and still have its conversations. You can talk to the agent in chat, or work in the studio and prompt the agent from there. Both drive the same project.

## What is settled and what is not

Everything above is the idea as the owner described it. The points below have not been decided.

- Does each project use one orchestrated conversation, several, or is that a choice per project?
- Is a studio tied to one project, or installed once and used by many? The owner has since said a studio can be thought of as a project, and that one video studio handles different videos rather than one studio per video, see [What is a studio?](what-is-a-studio.md).
- Can a project have more than one studio?
- When a project has several conversations, which one receives what you do in the studio? The [overview](overview.md) says chat and studio steer the same conversation, which is simple with one and needs a rule with several. Taken further in [Studio events and conversations](studio-events-and-conversations.md).
- What do the conversations in a project share: files, memory, studio state? Rules for extra folders are deferred, see [What is a studio?](what-is-a-studio.md).
- How does a sub-agent's run appear in the conversation, and how does its request for approval reach you?
- Pi Durable allows only one writer process per storage. Is there one store and runtime for all projects, or one per project?

One thing to keep in mind: using an official CLI avoids workarounds, but each vendor's terms still decide how a subscription may be used through it. We have not verified those.

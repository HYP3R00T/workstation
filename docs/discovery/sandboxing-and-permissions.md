# Sandboxing and permissions

Limiting what agents can touch. The discussion is paused, and nothing is decided.

## The owner's idea

- Use [nono](https://nono.sh/) to set the boundaries agents work within, and to keep track of things.
- One agent controls the whole workstation and can update the policies.
- All other agents are restricted within them.

## Why it matters

In a test, Antigravity overwrote a file outside its working folder without asking. See [Vendor CLI sub-agents](vendor-cli-subagents.md). A prompt or a tool's own settings are not enough of a boundary.

## What we found about nono

Researched on 2026-12-08 from cached pages read through a summarising tool. Verify versions and claims before relying on any of it.

- It uses Landlock on Linux and needs no root.
- A profile (JSONC) limits file paths, network domains and ports, commands, environment variables and credentials. A proxy can add credentials so the agent never sees them.
- It keeps an audit trail and can roll back the working folder from snapshots.
- Once a process is sandboxed, neither it nor its parent can loosen the limits. Changing them appears to mean restarting it with a new profile. That is our inference, since the documentation does not describe live edits.
- There is an option to approve access one path at a time. It is off by default and works on Linux only, not macOS or WSL2. A process reaching outside its grant is paused until something you control approves it: a terminal prompt, a webhook or a local helper, which could be our approval list.
- Claude Code and Codex have built-in profiles. Antigravity has none, though the home page lists it, so it needs a custom one.
- There is a Rust library and a Node package, but the Node package only sandboxes its own process. The practical route is for the host to start each agent with `nono run --profile <name>`.

## Cautions

- It is before version 1.0, and a recent release had security advisories.
- It is meant for a careless agent, not a hostile one, and shares the host's kernel.
- The built-in Claude Code and Codex profiles allow all network access.
- By default it does not cover Unix sockets addressed by path, or reading file metadata.
- We found no independent audit, and the press coverage is promotional.

## Suggested shape

The host starts each agent through nono. The controlling agent only proposes policy changes, and the host or the owner applies them, so a compromised controller cannot loosen its own sandbox.

## Still open

- Is a controlling agent needed at all, if a change means restarting the agent anyway?
- Who writes and maintains the Antigravity profile?
- How would per-path approvals connect to our approval list?
- What are the alternatives to nono? None compared yet.

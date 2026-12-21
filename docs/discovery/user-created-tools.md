# User-created tools

Letting the owner, or an agent the owner trusts, add new tools in a shared folder, instead of every tool being built into Core. Discussed with Rajesh on 2026-12-13. Parked: nothing is decided to build, and no code was changed.

## The idea

Today every tool is code inside Core, grouped on the Tools page. A user tool would be saved in a common place (for example `~/.workstation/tools`, and a project's own folder), so any conversation could use it. A "tool creator" would let an agent write one, the way the skill creator writes skills. It would be off by default and switched on for a few conversations the owner picks.

## Why it is parked

Most of what a custom tool would do is already possible, and nothing is blocked. A real tool adds convenience and control (it appears as a proper ability, works where there is no shell, checks its input, is switched on the Tools page), not a new capability. Revisit if "I wish this were a real tool" keeps coming up.

## What already covers it

- **Skills with scripts.** Instructions plus a script the agent runs with the shell. Covers "summarise my git history".
- **Code mode.** The agent writes a script on the spot that calls the conversation's tools.
- **Delegation.** A child agent does a one-off job and reports back.
- **MCP servers.** The normal way to plug in a web service or another program someone has already built.

A cheap step that needs no new mechanism: let an agent save a good code-mode script into a skill.

## Shape, if revisited

- A tool is a folder with `TOOL.md` (front matter: name, description, input schema, timeout, what it needs; body: when to use it) and a script. This mirrors `SKILL.md`.
- Locations: `~/.workstation/tools` and `<project folder>/.workstation/tools`. Not the shared `.agents` folder, because only we read this format and a cloned repository could carry code that runs.
- Same three on/off levels as skills and agents. Found tools are off until reviewed, and a project's tools stay off until the owner approves them.
- The Tools page gets a "Your tools" group with a source badge and a "changed since reviewed" mark. A changed file withdraws its approval.
- The tool creator is its own group, off by default. It writes a draft, checks the schema, dry-runs it, then asks the owner through `ask_human`. Nothing goes live before a yes.
- Two kinds of tool, and the choice between them is the first decision:
    - **Boxed-in script.** Runs in the code-mode sandbox and can only call the conversation's other tools, so it inherits the owner's switches. Low risk.
    - **Real program.** Any language, run with the owner's access like `bash`. Needs review of every tool and the sandboxing discussion, see [Sandboxing and permissions](sandboxing-and-permissions.md).
- Recommended order if built: boxed-in scripts first, leaving room for programs.

## Main risk

`bash` already lets one conversation run anything, so a tool adds no power to that conversation. The danger is carrying power across conversations: one with no shell calls a tool another wrote and so goes around the owner's switches. Review, off-by-default and "changed since reviewed" exist for this.

## What Durable offers

Checked in Pi Durable 1.8.0's README and Core's `tools/catalog.ts`.

- A tool is a name, description, JSON Schema for input (built with `@earendil-works/pi-schema`), and a function, with output limits and a replay setting.
- Extensions group tools and can be installed or replaced while running (`registry.install` with the same name replaces it; `uninstall` removes it). A running call finishes on the old code and the next call uses the new.
- A conversation's stored tool names outlive their code, so a removed tool just stops being offered.
- `callers` says whether the model, other tools, or both may call a tool. `deferred: true` keeps a tool out of the prompt until the model finds it with `tool_search`, meant for large sets such as an MCP server's.
- Tools can call tools (`api.executeTool`), which is how code mode and an MCP bridge work. Its docs describe MCP tools as named `mcp__server__tool`, one namespace per server.
- Durable has no folder-based tool loading of its own: the host decides what to install. That would be our job.

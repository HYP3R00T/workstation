# Design index

How Workstation works and why it is that way. Each page describes what is there now: change it in the same commit as the code, and delete what no longer holds. What was discussed on the way, and ideas not built, are in the git history: `git log --diff-filter=D -- docs/discovery` finds the commit that removed those notes.

| Page                                          | What it covers                                                                                          |
| --------------------------------------------- | ------------------------------------------------------------------------------------------------------- |
| [Code map](code-map.md)                       | The packages, the folders of Core and the web app, which may use which, and where to put new code       |
| [Core and its protocol](core-and-protocol.md) | Sign-in, the event stream, sends and crashes, model providers, the engine that wraps Pi                 |
| [Agents](agents.md)                           | What an agent is made of, the prompt, agent files, tools and switches, workers, questions               |
| [Running on Claude Code](claude-code.md)      | The installed Claude Code in pi's place: its sign-in, its steps, what it may reach, after a crash       |
| [Abilities](abilities.md)                     | Plugins, skills, agents, MCPs, hooks and tools on either program, and what was agreed about them         |
| [Preferences](preferences.md)                 | Which page a setting is on and why, what each program changes there, a project's page                    |
| [Athena and projects](athena-and-projects.md) | The coordinators, their files and memory, the work ledger, who said what, developing Workstation        |
| [Learning](learning.md)                       | Reviews of past work, proposals, undoing, whether a change helped, its model                            |
| [Answers and history](answers-and-history.md) | The row for each answer, counting helpers inside Claude Code, how instructions and settings were before |
| [Safety](safety.md)                           | What no agent can reach or do, how that is held, and what it does not stop                              |
| [Limits](limits.md)                           | How much memory and processor agents and studios may use, what waits, and what happens at the limit     |
| [Data and settings](data-and-settings.md)     | The owner's folder and the machine folder, a new computer, backups, updates, how settings are kept      |
| [Installing and updating](installing.md)      | The whole way at a glance: installing, running, updating, from a change to a version for everyone       |
| [Releases and updates](releases.md)           | How a merge becomes a dev version and that a stable one, versions, the changelog, how the app updates    |
| [The app and its parts](parts.md)             | The package, the command, and what a desktop app or an installer goes by                                |
| [Hooks](hooks.md)                             | Files that act at a moment of a conversation: the format, the owner's yes, what happens when one breaks |
| [Widgets](widgets.md)                         | Where widgets come from and who draws them                                                              |
| [Artifacts](artifacts.md)                     | Pages agents make to look at, their versions, what is kept and when it goes                             |
| [Sound](media.md)                             | Engines for speech to text and back, dictation, video, their cost                                       |
| [Studios](studios.md)                         | What a studio is, its two parts, what it may reach, reloading, what is not built                        |
| [UI conventions](ui-conventions.md)           | Icons, wayfinding, sizes, text levels, contrast                                                         |

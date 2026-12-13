# Information architecture

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

Where every piece of information and every setting in Workstation lives, at which scope, and why. Written on 2026-12-11 after Rajesh said he cannot tell where to find or configure things. The [Durable coverage](durable-coverage.md) map lists what Durable offers; [Feature reachability](feature-reachability.md) lists how each run control is reached; [UI conventions](ui-conventions.md) holds the visual rules.

## The decisions

Every setting belongs to exactly one scope, and each scope has exactly one home: the **machine** in Preferences, a **project** in its own page inside Preferences (a "Projects" group beside Client and Machine, instead of a slide-over), and a **conversation** in the right sidebar, which stays because those choices are changed mid-work beside the chat. Every settings header carries a scope chip (machine, the project's name, or the conversation) so you always know what you are editing, and a lower scope shows "Machine (…)" or "Project (…)" with a reset when it overrides. The split panel only **observes** (agents, outputs, context breakdown, spending); it never configures. The status bar and the sidebar header are the **at-a-glance** layer: connection, model, context, cost and running tasks. Everything is findable by name from one search, in Preferences and in the command palette, which jumps to the setting and highlights it. Each area has one icon used in its nav entry, its header and its palette entries. Words that repeat what the nav already says, and sentences that explain the obvious, are removed; details live in tooltips and on their page.

## Homes

| Home                   | Purpose                                                              |
| ---------------------- | -------------------------------------------------------------------- |
| Primary sidebar (left) | Where you are: Conversations, Studios, Coordinator, Preferences      |
| Secondary list         | The things of that area: projects, sections and conversations        |
| Conversation header    | The conversation's title and place (project › section)               |
| Message box            | Run controls: send, steer, queue, stop, continue, model and thinking |
| Right sidebar          | This conversation's settings, with an at-a-glance header             |
| Split panel            | Observing the work: agents, tasks, outputs, context breakdown        |
| Preferences › Client   | This browser: appearance, keys, chat behaviour                       |
| Preferences › Machine  | Core's defaults for everything                                       |
| Preferences › Projects | One page per project: its overrides of the machine's defaults        |
| Status bar             | Toggles for the sidebars and panel, connection, tasks, coordinator   |
| Command palette        | Every action and every setting, by name                              |

## Every item

Scope: M machine, C client (this browser), P project, V conversation, R run or turn, T tool call. Status: yes, partly, no.

| Item                                            | Scope                   | Home                                                                 | Why there                                    | Status                          |
| ----------------------------------------------- | ----------------------- | -------------------------------------------------------------------- | -------------------------------------------- | ------------------------------- |
| Send, steer, queue, withdraw                    | R                       | Message box; waiting messages above it                               | Happens while you type                       | yes                             |
| Stop and continue (no pause in Durable)         | R                       | Message box main button; `/stop`, `/continue`                        | Same place as sending                        | yes                             |
| Fork and edit a message                         | V                       | Hover actions on messages                                            | Acts on one message                          | yes                             |
| Compact and reset                               | V                       | Palette and `/compact`, `/reset`                                     | Rare; named actions                          | yes                             |
| Model and thinking level                        | V (P, M default)        | Message box; project page; Preferences › Agents & Providers          | Changed often, seen while writing            | yes                             |
| Provider sign-in and enabled models             | M                       | Preferences › Agents & Providers                                     | Set once per machine                         | yes                             |
| Tool switches                                   | V, P, M                 | Right sidebar; project page; Advanced › Tools                        | Changed per task; defaults set rarely        | yes                             |
| Tool rules (replay, deferred, callers)          | M                       | Advanced › Tools                                                     | Expert, rare                                 | partly (machine only)           |
| Tool descriptions                               | M                       | Advanced › Tools                                                     | Expert, rare                                 | yes                             |
| Code mode and its limits                        | V switch, M limits      | Right sidebar Tools; Advanced › Code mode                            | Switch per task, limits rare                 | yes                             |
| Subagents and background agents                 | V                       | Tools switch; panel › Agents                                         | Watched while they run                       | yes                             |
| Other agents (Antigravity, Codex, Claude Code)  | V, P                    | Tools switch "Other agents"; panel › Agents                          | Same as subagents; needs a folder            | partly (no terminal attach yet) |
| Reminders and timers                            | V                       | Tools switch; panel › Agents › Tasks; status bar count               | Watched over time                            | yes                             |
| Questions (`ask_human`)                         | T                       | Card in the transcript                                               | Needs your answer in place                   | yes                             |
| Tool-approval gates                             | T                       | Card in the transcript                                               | Same as questions                            | no                              |
| Skills on and off                               | V, P, M                 | Right sidebar; project page; Advanced › Skills                       | Like tools                                   | yes                             |
| Skill folders (predefined and custom)           | M                       | Advanced › Skills                                                    | Set once                                     | partly → B1                     |
| Skill contents viewer                           | M                       | Advanced › Skills, split viewer                                      | Reading a skill before trusting it           | no → B1                         |
| Instructions layers                             | M, P, section, V        | Advanced › Instructions; project page; section dialog; right sidebar | Each layer where its scope lives             | yes                             |
| Folder instruction files                        | P (folder)              | Right sidebar › Instructions                                         | Shown with the conversation they reach       | yes                             |
| Named texts (prompts registry)                  | M                       | Advanced › Instructions                                              | Expert, rare                                 | yes                             |
| Final prompt                                    | V                       | Right sidebar › Instructions icon                                    | Checking what this conversation's model gets | yes                             |
| Hooks: check after edits                        | P (command), M (on/off) | Project page; Advanced › Hooks                                       | The command belongs to the project's code    | yes                             |
| Hooks: review once                              | P, M                    | Project page; Advanced › Hooks                                       | A policy per project                         | yes                             |
| Context meter                                   | V                       | Sidebar header (percent); panel › Context (breakdown)                | Glance vs detail                             | yes                             |
| Summarize when full, thresholds                 | V, P, M                 | Right sidebar Context; project page; Advanced › Context              | Per conversation when a long one needs it    | yes                             |
| Turn limit                                      | V, M                    | Advanced › General (machine); not per conversation in UI             | Rare                                         | partly                          |
| Retries, stream timeouts, queue modes, recovery | M                       | Advanced › Connection and reliability                                | Set once                                     | yes                             |
| Attribution header                              | M                       | Advanced › Connection and reliability                                | Set once                                     | yes                             |
| Images in messages                              | R                       | Message box "+", paste, drop                                         | Part of writing                              | yes                             |
| Usage and cost                                  | V, M                    | Chip under answers; sidebar header; panel › Context                  | Glance and detail                            | yes                             |
| Reports (Durable's errors)                      | M                       | Status bar reports button                                            | Rare, but must be noticed                    | yes                             |
| Task tree                                       | V                       | Panel › Agents; status bar count                                     | Watched while running                        | yes                             |
| Themes, accent, fonts                           | C                       | Preferences › Appearance; `/theme`                                   | Per browser                                  | yes                             |
| Keys                                            | C                       | Preferences › Keyboard                                               | Per browser                                  | yes                             |
| Send on Enter                                   | C                       | Preferences › Chat                                                   | Per browser                                  | yes                             |
| Logging level                                   | M                       | Advanced › General                                                   | Debugging only                               | yes                             |
| Signed-in browsers                              | M                       | Preferences › Signed-in browsers                                     | Security, rare                               | yes                             |
| Coordinator profile and memory                  | M                       | Preferences › Coordinator; the coordinator window                    | Its own area                                 | yes                             |
| Studios                                         | M                       | Primary sidebar › Studios                                            | Its own area                                 | partly                          |
| Workflows                                       | P                       | Not built (paused)                                                   | —                                            | no                              |
| Project name, icon, folders                     | P                       | Project page (header, pencil)                                        | Identity of the project                      | yes                             |
| Sections and their instructions                 | section                 | Project's ⋯ menu › section dialog                                    | Small, rare                                  | yes                             |

## What I question

- **Right sidebar for conversation settings.** It stays: those switches change mid-task and must sit beside the chat. It shrinks to frequent things (Context, Tools, Skills, Instructions), each a folded row with a count, and links to the page for details.
- **Project settings as a slide-over.** It moves into Preferences as a page under a "Projects" group: one place for every settings page, searchable, with the same layout and scope chip. The project's ⋯ menu and the sidebar gear open that page.
- **At a glance versus configurable.** Glance: status bar, sidebar header, chips under answers. Configure: the three homes. Observe: the panel.
- **What goes.** Titles that repeat the nav ("Conversations" over the conversation list, "On this computer"), page intros that restate the title, the skill-folder dropdown and its sentence, descriptions and token counts inline in switch lists (tooltips instead), sentences for unavailable tools (a muted row with a tooltip).
- **Findable by search.** Every Preferences page, every setting by its title and synonyms, every project page, and the run commands.

## What is built from this (2026-12-11)

1. Skills page: folder rows (predefined and custom, show or hide, remove custom, add with the folder picker), refresh icon, skill rows of name, scope and switch, and a split viewer of the skill's files with an open-in-file-manager icon.
2. Names and switches only in the project page's and sidebar's skill and tool lists.
3. Redundant titles and sentences removed across the app.
4. Right sidebar tools: compact rows with icon, name and switch; group rows with a count and switch; unavailable rows muted with a tooltip.
5. Settings search in Preferences and the palette, one icon per area, and a scope chip in every settings header.
6. Project settings as a page in Preferences.

# Settings pages: Instructions, Agents, Skills, Tools

> **Superseded in part (2026-12-13).** Core no longer has `list_files`, `search_files`, `load_skill`, `schedule_reminder`, checks after edits, the review step, prompt overrides, tool description or rule overrides, or the Hooks settings page. Skills load by reading their `SKILL.md`. See [Engine seam and layers](engine-seam-and-layers.md). The text below is kept as the record of what was decided then.

A design note, written on 2026-12-13 and not committed. Built the same day (section 9 says where the build differs). Rajesh asked on 2026-12-13 for one proper design of the four Advanced pages, which grew separately and now disagree. Rules it follows: [UI conventions](ui-conventions.md) (icon-first, three text levels, no inner borders), the pixel-perfect and full-width preferences, strong defaults with deep customization. Code read: `apps/web/src/features/preferences/{InstructionsPage,AgentsPage,SkillsPage,ToolsPage,layout}.tsx`, `components/SwitchGroup.tsx`, `conversations/FolderField.tsx`, `skills/groups.ts`, `packages/protocol/src/skills.ts`, `apps/core/src/agents/scan.ts`.

## 1. What is wrong today (found in the code)

| Page         | Finding                                                                                                                                                                                                                                                                                   |
| ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| All          | `layout.tsx` already lists `tools` and `skills` as wide, but `instructions` and `agentdefs` as narrow (`max-w-3xl`), which is the narrow column in the screenshots. Each page also draws its own folder rows, group headers and chevrons.                                                 |
| Instructions | `Row` has two shapes: a row with no children is indented 24px and has no chevron, a row with children has a chevron at 6px. That is the left/right skew. The `n` prop is the 1 to 13. Some children are editors, some a read-only box, some only a link button, with no visual cue which. |
| Agents       | `AgentsPage` has no add-folder: roots come from `agentRoots()` in Core, fixed to `.agents`, `.claude` and plugins. "10 of 10 on" is `enabled of status ok`. New agent starts from a raw `TEMPLATE` string in a textarea.                                                                  |
| Skills       | Folders have add (picker only, no drop) and remove for custom ones. The group `agnostic` is titled "Any agent (.agents)" in `SKILL_GROUPS`.                                                                                                                                               |
| Tools        | `ToolsPage` does not use `SwitchGroup`, so Files, Commands and the rest cannot fold, although Skills groups can. Every row shows a one-line description, and the code, schema and description editor are buried in the expanded row.                                                      |

## 2. The shared pattern

Four small building blocks, used by all four pages. Each already half exists; the work is to unify them.

### 2.1 Page frame

- Every settings page fills the area edge to edge. `PAGE_WIDTH` keeps `narrow` only for pages that are a short form (account, connection, advanced switches); the four pages here become `wide`. Text lines inside a row are capped by truncation, not by a column.
- A frame has one top bar: page icon and title on the left, then on the right the page's tools in a fixed order: view toggle (if any), search or filter, refresh, add. Counts live here as a quiet chip next to the title, never in a sentence ("10 agents", "29 skills", "62 tools").
- Below the bar, sections separated by 24px with a `text-sm` semibold heading at the secondary level. No inner borders.

### 2.2 `FoldList` (one row anatomy)

A single row component for every list on the four pages, replacing the per-page rows and extending `SwitchGroup`:

```text
[chevron 14] [icon 16] Name  · quiet meta                       [status] [actions…] [switch]
```

- The chevron slot is always reserved, even for a row that cannot expand (it shows nothing), so names line up in one column. This is the fix for the skew.
- Right side has a fixed order and fixed slots: one status chip at most, up to two 28px icon actions, one switch. A row lacking one keeps the slot empty, so switches share one right edge.
- Row height 36px, sub-rows 28px. Expanded content is indented to the name column (not the chevron).
- Groups use the same row with a count (`3/7`) and an all-switch, which is the current `SwitchGroup`. Groups fold; open state is remembered per page in the browser (already how `SwitchGroup` works).

### 2.3 `FolderSet` (one add-folder mechanism)

One component for every place folders are listed, built from `FolderField` (projects) and the Skills `RootRow`:

- Rows: folder icon, label, mono path (tooltip with full path), count of items found, a switch to include or exclude it, and an `X` for folders the owner added (built-in ones cannot be removed, only switched).
- A missing folder shows `FolderX` and a quiet "not on this computer", still switchable.
- Below the rows, one dashed target: a `FolderPlus` button and the text "or drop a folder's path". Dropping text, as in `pathsFromDrop`, adds it. It opens the same `FolderPicker`. The only copy of this strip is in `FolderSet`; the project dialog, Skills and Agents all render it.
- The header has `RefreshCw` ("look again") and the folder count is the section's chip.
- The list is collapsible. It starts open on first visit when the owner has added nothing, and folded afterwards, so it stops pushing the real content down.

Core needs one addition: agent roots become `builtin + added`, like skills (`PUT /api/agent-defs/roots` with `add`, `remove`, `roots: {path: on}`, stored beside the skill roots). Added agent folders are read-only sources, like `.claude/agents`; only `~/.agents/agents` is written to.

### 2.4 Detail expansion

When a row expands, the body is always one of three kinds, each with the same chrome, so the owner knows what to expect:

| Kind | Look                                               | Use                                         |
| ---- | -------------------------------------------------- | ------------------------------------------- |
| Edit | Text area, `Undo2`, `RotateCcw` (if changed), Save | Texts Workstation owns or the owner owns    |
| View | Read-only block, mono, `Copy` icon                 | Fixed texts, found files, schemas, code     |
| Jump | A single `SquareArrowOutUpRight` row naming a page | Things edited elsewhere (tools page, files) |

The kind is signalled on the collapsed row by the trailing icon: `Pencil` (Edit), `Eye` (View), `ArrowUpRight` (Jump). That answers "somewhere I can edit it, somewhere I can't".

## 3. Instructions

Goal: no numbers, aligned, every row of one of the three kinds, grouped by when the text is sent.

- Remove the `n` column and the `SetBy` badge as text. The badge becomes the trailing icon above, plus a tooltip: "Yours", "Workstation's", "Found in files".
- Order stays as the model sees it (it matters), but order is communicated by position and a quiet vertical rail, not numbers. Section headings: **In every request** (system prompt) and **At other moments**.
- Curated table, one row each:

| Row                                                                             | Kind           | Notes                                                        |
| ------------------------------------------------------------------------------- | -------------- | ------------------------------------------------------------ |
| Tool descriptions                                                               | Jump → Tools   | Edited per tool on the Tools page                            |
| Code mode's tool list                                                           | View           | Generated per request; cannot be replaced                    |
| Skills list                                                                     | Edit (preface) | Plus a Jump chip to Skills                                   |
| Folder files (AGENTS.md or CLAUDE.md)                                           | View           | Shows the search rule; the files are edited in their folders |
| Workstation                                                                     | View           | Where the conversation runs                                  |
| Your instructions for every conversation                                        | Edit           | The coordinator too                                          |
| Coordinator, project, section, conversation                                     | Jump (menu)    | One row with three Jump entries instead of a prose sentence  |
| Summary, Handoff, Subagent preface, Failed check, Reminder, Conversation titles | Edit           | Each shows "Changed" chip and the default on request         |

- Descriptions become the row's one-line secondary text, truncated, full text in the tooltip, per UI conventions. The long "AGENTS.md, or else CLAUDE.md, in a conversation's folder…" sentence moves into the expanded View.
- Expanded content sits in the name column; Save and revert icons sit bottom right of the editor, as now.

## 4. Agents

Layout: wide page, three sections, top bar with count chip ("10"), search, refresh, new agent.

1. **Agents** first (it is the point of the page). `FoldList` rows: face, name, source chip (plugin, yours, project), mode chip only for `ask`, then Edit or Copy-to-yours, then the switch. Expanded: description, instructions (View), and a table of the optional fields.
2. **Where to look** (renamed from Folders): `FolderSet` (§2.3) with the built-ins (`Project .agents`, `Your .agents`, `Claude Code`, one per plugin) plus added folders.
3. **Delegation** (renamed from Delegation order): the same `FoldList` rows, with drag handles instead of up/down arrows, as `GripVertical`; arrows stay as keyboard fallback. A one-line caption in the section tooltip: "Work handed off goes to the first one that is on and has tokens left." Shown last because it is rarely changed, but its toggles remain reachable from the top bar via a "Delegation" anchor icon.

Wording: "Delegation order" and "Folders" are replaced as above; the count is a chip, not "10 of 10 on". If some are off, the chip reads `8/10` with a tooltip "8 on, 10 found".

### 4.1 New agent as a form with a raw toggle

A full-width editor replaces the list while open (same place as now), with a two-way toggle `Form | File` (segmented, icons `SlidersHorizontal` and `FileCode`). Both views edit the same state; switching parses or serializes `agentText`. A file that cannot be parsed keeps File view and shows the parse error under the toggle.

Form fields, two columns, required first:

| Field        | Required | Control                                                                 |
| ------------ | -------- | ----------------------------------------------------------------------- |
| Name         | Yes      | Text; checks letters, digits, `.`, `_`, `-`; shows the file path result |
| Description  | Yes      | One line; hint says the model reads this to choose the agent            |
| Instructions | Yes      | Large text area (the body)                                              |
| Tools        | No       | Multi-select grouped like the Tools page; "All the caller has" default  |
| Model        | No       | Select of the owner's usable models; default "Inherit"                  |
| Mode         | No       | Two options: Be (default) or Ask, each with an icon and a tooltip       |
| Tone         | No       | Combobox: `concise`, `friendly`, `formal` or free text                  |
| Avatar       | No       | Face picker grid (the `AgentFace` set) with a Shuffle icon              |
| Color        | No       | Swatch row                                                              |
| Skills       | No       | Multi-select of found skills                                            |
| Max turns    | No       | Number, only visible when Mode is Ask                                   |

Optional fields sit under a quiet "Optional" heading with a chevron; the form opens with only the three required fields and Tools visible. Every optional field shows its default as placeholder, never as saved text, so the file stays minimal. A live preview strip shows the avatar, the name, and the `#name` chip as it will look in the header. Save writes `~/.agents/agents/<name>.md`. Editing an existing agent uses the same editor.

## 5. Skills

Same frame. Top bar: count chip ("29"), search, refresh, add.

- **Folders** use `FolderSet`: Workstation, Agents, Claude Code, Pi, Built in, Codex, Hermes, Claude synced, plus anything added, each with a switch and drag-to-add. This replaces the current separate add and picker buttons.
- **Skills** use `FoldList` groups. Group names are the one real decision (§8).
- The current "15 of 29 on" becomes the count chip, as for agents.

### 5.1 Naming scheme

The groups are of two kinds, and the names should say which:

- **By who can use it:** one shared group for the `.agents` folder (and Workstation's own folder).
- **By vendor:** Claude Code, Codex, Gemini, Pi, Hermes. Their folders belong to one tool.

"Any agent" reads like a setting ("applies to any agent"), not a location. A better scheme names the folder's role, not the audience:

| Candidate        | Reads as                                              | Trade-off                                                  |
| ---------------- | ----------------------------------------------------- | ---------------------------------------------------------- |
| Shared (.agents) | Skills every agent reads from the common folder       | Short, accurate, pairs with a vendor group's "Claude Code" |
| Agent-agnostic   | The word Rajesh floated                               | Accurate but heavy and jargon                              |
| Universal        | Works everywhere                                      | Overpromises: a skill may still depend on one tool         |
| Default          | Rajesh found this misleading: a default suggests "on" | Confuses with on/off defaults used everywhere else         |

Decided (Rajesh, 2026-12-13): **Shared (.agents)**. It matches the word "shared" already used for the `.agents` folder in [Agents: one registry](agents-registry-and-modes.md), is neutral about on or off, and sits naturally beside "Claude Code" and "Codex".

## 6. Tools

- Group headings fold and open with `FoldList` groups (the same `SwitchGroup`), start folded on first visit, remembered afterwards. Each group row has the group switch and a count (`4/5`).
- The one-line description under each tool name is removed everywhere. A tool row is: chevron, name, mono id, "edited" and "rules changed" chips, switch.
- A three-way view toggle in the top bar (segmented, remembered in the browser), each with an icon and a tooltip:

| View         | Icon        | Collapsed row           | Expanded row                                         |
| ------------ | ----------- | ----------------------- | ---------------------------------------------------- |
| Names        | `List`      | Name and id only        | Everything, as now                                   |
| Descriptions | `AlignLeft` | Name, id, one-line text | Everything, as now                                   |
| Code         | `Code`      | Name and id             | Expands straight to the schema and the source, first |

The Code view puts the JSON schema and the code (fetched from `/api/tools/source` on open) at the top of the expanded body; the description editor and rules follow. In every view all content is reachable by expanding; the toggle only changes the collapsed line and which block comes first.

- `Needs a project folder` becomes a `FolderX`-style icon chip with a tooltip.
- Group description sentences ("Read and change files in the project's folder") move to the group's tooltip.

## 7. Build order (when approved)

1. Page frame and `PAGE_WIDTH` changes, `FoldList`, `FolderSet` as components with tests for alignment and the aria labels (extends `icon-buttons.test.ts`).
2. Tools (smallest change, proves `FoldList` and the view toggle).
3. Instructions (curation, uses the three kinds).
4. Skills (swap in `FolderSet`, rename the group in `SKILL_GROUPS`).
5. Agents (Core agent-root endpoints, then `FolderSet`, delegation, then the form editor, the largest piece).

Each step is checked in the browser in light and dark with `$ui-showcase`-style screenshots.

## 8. Open questions

- **Decided 2026-12-13:** the group is named **Shared (.agents)**, chosen by Rajesh.
- Whether added agent folders may ever be writable. Leaning no: only `~/.agents/agents` is written, as decided in [Agents: one registry](agents-registry-and-modes.md).
- Whether Delegation belongs on the Agents page (leaning yes) or on the Tools page next to the `delegate` tool.

## 9. What was built (2026-12-13, uncommitted)

All four pages follow the design. Checked in a scratch Core and Vite at 1600 by 1000, light and dark, with `tsc`, Biome and the web, protocol and Core test suites passing (a new Core test covers added and hidden agent folders).

- **Shared parts:** `components/settings-parts.tsx` (`PageBar`, `Section`, `ListRow`, `SwitchGroup`, `FilterBox`, `IconChoice`, `KindMark`, `Chip`, `CopyBlock`) and `components/FolderSet.tsx`. `PAGE_WIDTH` makes Instructions and Agents wide.
- **Core:** `PUT /api/agent-defs/roots` (`roots`, `add`, `remove`, as for skills), stored as `customAgentRoots` and `hiddenAgentRoots`; added folders are read last and read-only; a hidden folder is counted but not scanned. `AgentDefRoot` gains `active` and `custom`; `AgentDefScope` gains `custom`.
- **Differences and gaps:**
    - The Model field of the agent form is a text box (`provider/model`), not a picker of usable models.
    - Delegation has drag handles and keeps the up and down arrows beside them.
    - The project dialog still uses its own `FolderField`; it was not moved onto `FolderSet`.
    - The Instructions counts at the top are a plain total, and the owner label (You, Workstation, Found) is in the row's tooltip.
    - Browsers give no path for a folder dragged from the file manager, so a drop only works for a path as text or a file link; otherwise the strip says to use the folder button.

### 9.1 Revision after review (2026-12-13)

- **Removing folders.** Every folder, built-in or added, has a remove cross on hover (always on touch). A removed built-in folder is remembered per machine (`removedSkillRoots`, `removedAgentRoots`) and stays out of rescans until a Restore icon, shown in the section header while any are removed, brings them back (`restore: true` on the roots endpoints). The switch stays.
- **Drop zone.** The permanent dashed strip is gone. The Folders section is the drop target: an outline appears only while something is dragged over it, and the add button in its header does the same by browsing.
- **Order.** Skills come first and Folders second: the list is what people come for, the folders are how it is fed.
- **Counts.** The bare chip at the top of every page is gone. Sections say what they count in words: "15 of 29 on", "5 of 8 on", and for agents "10 agents" (or "8 of 10 on" when some are off).
- **Athena's tools.** The coordinator page lists every tool in the Tools page's groups, with a switch each (written to the coordinator conversation, over the machine's switches), the same view toggle, and a "Cannot run here" chip for tools that need a folder.
- **Workspace folders for Athena.** The global coordinator has no project, so its file and shell tools had no folder and showed "Cannot run here". The owner can now give it workspace folders (`GET/PUT /api/workspace-folders`, state `workspaceFolders`): the first becomes its working folder, and `admin_create` for a project takes `makeFolder` to create the folder first, only inside one of them (paths that climb out are refused). Project coordinators and workers are unaffected.

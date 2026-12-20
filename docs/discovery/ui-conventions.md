# UI conventions

How the web app looks and behaves, so new work matches. Set on 2026-12-11 after Rajesh asked for icon-first controls, clear hierarchy and AA contrast. The checks that enforce parts of it are named in each section.

## Icon-first

Use text only when no commonly accepted icon exists. Otherwise a button shows only its icon, with an `aria-label` and a tooltip naming the action and its key. `IconButton` (and the message box's `BoxButton`) take a required `label` and do both. `components/icon-buttons.test.ts` fails on an icon-sized button without an `aria-label`.

Text stays in these places:

- Menus, because they are lists of names.
- The committed action of a dialog or editor (Save, Create, Delete); Cancel may stay beside it.
- Answers to the agent's questions (Yes, No, Decline, Discuss, Answer).
- Navigation rows (sidebar items, Preferences pages), where the name is the content.
- The open panel tab names itself; the others show only their icon.
- Scope chips (This browser, Machine, Project, Conversation) in settings headers, because no common icon names a scope.

## Wayfinding

- **One icon per area**, the same in its nav entry, its page header and its search results: `TAB_ICONS` in `PreferencesNav.tsx` for Preferences pages, `toolGroupIcon` in `features/setup/tool-icons.ts` for tool groups, a project's own icon for its page.
- **Scope chip** (`components/ScopeChip.tsx`) at the top of every settings surface: Preferences' client pages, the machine switch on machine pages, a project's page, and the right sidebar (Conversation, or Project or Machine while a new conversation is a draft).
- **Settings search** (`features/preferences/search.ts`): every page, every declared setting, the parts of pages that are not plain settings, and each project's page, by title and by other words. The box at the top of Preferences and the command palette both use it; choosing one opens the page and highlights the row (`data-setting`). `search.test.ts` checks that every setting is found by its title.
- **No title that repeats the nav.** A secondary sidebar's title is for screen readers only; pages do not open with an intro paragraph; explanations go in tooltips.

## Canonical icons

Reuse these (lucide) for the same action everywhere.

| Action                          | Icon                         |
| ------------------------------- | ---------------------------- |
| Send                            | `ArrowUp`                    |
| Stop                            | `Square` (filled)            |
| Continue a stopped answer       | `Play` (filled)              |
| Steer (join the work now)       | `CornerDownRight`            |
| Queue (send after the answer)   | `ListPlus`                   |
| Withdraw, close, remove an item | `X`                          |
| Delete for good                 | `Trash2`                     |
| Reset to the default or machine | `RotateCcw`                  |
| Revert or undo unsaved edits    | `Undo2`                      |
| Look again, reload              | `RefreshCw`                  |
| Try again                       | `RotateCw`                   |
| Edit                            | `Pencil`                     |
| Copy                            | `Copy`                       |
| Branch (fork)                   | `GitBranch`                  |
| Jump to the latest              | `ArrowDown`                  |
| Settings of a project           | `Settings`                   |
| Its page in Preferences         | `SlidersHorizontal`          |
| Open in the panel               | `PanelRightOpen`             |
| Back out of Preferences         | `ArrowLeft`                  |
| Import, export                  | `Upload`, `Download`         |
| Clear a list                    | `BrushCleaning`              |
| Disconnect, sign out            | `Unplug`, `LogOut`           |
| Panel tabs                      | `Bot`, `FileOutput`, `Gauge` |

## Sizes

- **Icons.** 18px in the primary sidebar's navigation; 16px inline and in buttons (the default); 14px in dense rows and 12px only inside the 28px message-box buttons' filled shapes.
- **Hit targets.** 28px for icon buttons (`IconButton` default `icon-sm`), 32px for primary controls; never the 24px `icon-xs`.
- **Spacing.** Steps of 4, 8, 12, 16 and 24px (Tailwind 1, 2, 3, 4, 6). Rows in a list share one height; sections are 24px apart, rows inside them 4–8px.

## Text levels

Three levels only:

- **Primary** (`text-foreground`): content, titles and names.
- **Secondary** (`text-foreground/80`): section headings and supporting facts. Headings are sentence case and semibold, never small grey capitals.
- **Muted** (`text-muted-foreground`): minor hints, counts and disabled states only.

Headings: page titles `text-base` semibold, region titles (sidebar and sheet headers) `text-sm` semibold, section titles `text-xs` or `text-sm` semibold at the secondary level. A setting's description is one line, with the whole text on hover.

## States

Selected rows take the raised fill and the primary text; hover the raised fill at lower strength; focus-visible the ring colour; disabled halves the opacity. Toggles inside a control show their state with a raised fill (`aria-pressed`).

## Contrast

Every theme meets WCAG AA: 4.5:1 for text (including the muted level, errors and warnings) and 3:1 for the accent, focus ring and success colour, against the base, window and raised surfaces. `themeTokens` raises colours that fall short, for custom themes too, and moves an accent away from its text when neither black nor white reads on it. `packages/protocol/src/themes.test.ts` checks every built-in theme with every accent.

## What changed on each screen (2026-12-11)

- **Message box.** Send, Stop, Steer, Queue and Continue are icon buttons; a steer/queue icon switch while the agent works; waiting messages above the box with an icon and ×.
- **Transcript.** The owner's messages and the agent's final replies stay open. Each turn groups handoffs, worker reports, tools and interrupted attempts into one expandable activity row. The row shows live status and recorded run time when available. Questions that need an answer stay visible as cards. Jump to the latest is a round arrow.
- **Conversation list.** Plain "Conversations" title instead of small capitals; section headings at the secondary level; "Project settings" in a project's menu.
- **Right sidebar.** A status header; one-line summaries on folded sections; secondary-level section titles; Context's breakdown moved to the panel behind an icon; Revert is an icon.
- **Panel.** Icon tabs, with the open one named; secondary-level headings.
- **Project settings.** A page in Preferences under Projects; "Machine (…)" in each control and a reset icon instead of inheritance labels.
- **Preferences.** Reset, Revert, Edit, Remove and Look again are icons; descriptions one line; Close Preferences is a back arrow.
- **Appearance, providers, account.** Import, export, copy theme, disconnect and sign out are icons.
- **Error states.** "This part of the window failed to draw" with Try again and Reload as icons.
- **Themes.** Catppuccin Latte, Solarized Light, Nord and Gruvbox Dark had error, warning or success colours below AA; they are raised now.

Not changed yet: dialog Cancel buttons, the scope badges on settings, the status bar's connection text, and the question cards' answers, which stay as text by the rules above.

## The visual regression showcase

`$ui-showcase` is the Hello World of the interface: one call that makes a conversation show every kind of thing it can draw, so a cosmetic change can be judged on one page. The skill ships with Workstation (`skills/builtin/ui-showcase`, listed under "Built in") and works with a real model or the stub model.

The steps, one per heading: thinking and headings; a tool card that succeeds (`stub_report`); one that fails (`stub_fail`); text, lists, a task list, a quotation, a table, links and code blocks in several languages; one question of each kind (text, single, multi, confirm); a web page and a picture written as file cards; a subagent card; two rate-limit errors in a row, which group into one row (the stub does this before its long answer); a long answer that scrolls; and a summary.

- **Switches.** The skill's `enable-tool-groups: stub` line turns the Test tools on for the conversation that calls it, so nothing else has to be set. Those tools are off everywhere else. The file and subagent steps need the Files and Subagents tools (and a project folder, for files); without them the step says which is off and goes on. The skill never switches those on itself: that would be a permission the person did not give.
- **Stub model.** A message with "ui showcase" in it walks the steps itself, the same way each time (`apps/core/src/providers/showcase.ts`), so screenshots of it can be compared between changes.
- **Real model.** It follows the numbered steps in the skill; the look is the same, the words differ.
- **When to run it.** After a change to message, tool-card, question, error, table, code or file styles, in light and dark.

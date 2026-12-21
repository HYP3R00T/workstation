# Commands, preferences and logging

What was built on 2026-12-10 for the command palette, key bindings, slash commands, Preferences and Core's log. The owner approved the design as written in the research note `research/commands-keybindings-preferences.md` in the project's library, which compares Console and VS Code. This note records what exists in the repo and where.

## Commands

Every action is declared once, in `apps/web/src/commands/registry.ts`'s `Command` shape: an ID, a title, a category, an optional `when` clause, optional slash names, optional default keys, and `run`. The palette, the slash names in the message box, key presses and buttons all end in the same `run(id)`.

- **Context keys** (`context-keys.ts`) are flat values describing where the user is: `focus` (from the focused element's `data-focus`), `paletteOpen`, `primaryExpanded`, `secondaryOpen`, `activity`, `rightPaneOpen`, `settingsOpen`, `narrow`, `platform`, and later `studio` and studio-prefixed keys.
- **`when` clauses** (`when.ts`) use a small language: `&&`, `||`, `!`, `==`, `!=`, parentheses, quoted strings. A clause that does not parse never matches.
- **Key resolution** (`bindings.ts`) works like VS Code: of the rules whose `when` holds, the user's win over a studio's, which win over the defaults; then the more specific `when`; then the later rule. A rule whose command starts with `-` removes earlier rules for that command.
- **Typing protection**: in a text field, plain keys and editing keys (Mod+C, arrows and so on) stay with the field unless the command says it works while typing, as the palette and Preferences do.
- **Keys** are written `Mod+Shift+K`; Mod is Cmd on a Mac and Ctrl elsewhere.

The first commands live in `apps/web/src/app/commands.ts`: show all commands (Mod+K, Mod+Shift+P); expand or shrink the primary sidebar (Mod+B); show Conversations (Mod+Shift+E) or Studios (Mod+Shift+S); manage machines (Mod+Shift+M); show or hide the side list (Mod+Shift+B) and the inspector (Mod+Alt+B); open Preferences (Mod+,, `/settings`) and keyboard shortcuts (Mod+Alt+K, `/keys`); select a model (Mod+Alt+M, `/model`) and set the thinking level (`/thinking`); connect providers (`/providers`); select a theme (Mod+Alt+T, `/theme`), switch between light and dark, follow the system; signed-in browsers (`/account`); sign out (`/logout`); and focus the message box (`/`).

## Preferences

Settings are declared once in `packages/protocol/src/settings.ts`, with a key, tab, title, description, type, default and a **place**. Core checks writes against these declarations, clients check what they read back with the same `validSettingValue`, and the web app draws the page from them, so a new setting is one entry there.

There are two places, and the owner chose on 2026-12-10 that themes and key bindings stay strictly in each browser:

| Place     | Kept by                                                                                                                                                                                     | Settings now                                                                                                          |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `client`  | this browser (localStorage), never sent to Core                                                                                                                                             | light or dark, the light and dark themes, custom themes, key rules, send with Enter, sidebar sizes and which are open |
| `machine` | that machine's Core, in the owner's folder's `settings/preferences.json` (settings marked `local` in `~/.workstation/core/preferences.json`, see [Your folder](data-folder.md)), owner-only | the models the model picker offers, in order; the log level; later studios and memory                                 |

A new browser starts from the defaults; themes move between browsers by export and import. Nothing is shared across all machines yet: that needs one machine to copy from, and is not built.

| Method and path          | What it does                                                                                                |
| ------------------------ | ----------------------------------------------------------------------------------------------------------- |
| `GET /api/preferences`   | This machine's set values and a revision                                                                    |
| `PATCH /api/preferences` | Set machine values (`null` resets one), naming the revision the change is based on; client settings get 400 |

A change based on an old revision gets 409 with the current preferences, and the web app redoes its change on them once. Every change is also sent as a `preferences` event on the event stream. The web app caches the machine's copy in localStorage, and applies the theme from its own client settings before React starts, so nothing flashes.

**Moving existing values.** Until the split, Core kept client settings and key rules too. Core now keeps what an older file holds of them, read-only, as `earlierClient` in `GET /api/preferences`. A browser with no client settings of its own takes them once (or, failing that, from its old cache), then they are its own. Nothing set earlier is lost.

The page's categories sit in the secondary sidebar in two groups that fold away, as in Console: Client (Appearance, Keyboard, Chat, General) and Machine (Agents & Providers, Signed-in browsers, Studios, Memory & Data, Advanced). A machine page has a small switch of the machines in its header, each with its connection; the one chosen stays for every machine page and across reloads. Close Preferences sits at the bottom of the list, beside the gear that opened it. Provider sign-ins run in a dialog, and every surface uses the theme's colours. Keyboard lists every command with its keys, `when` and source, and can search, change, remove and reset; a key already used where the command applies is named. Agents & Providers has three columns that each scroll on their own, each with a heading and a sentence saying what it is for: Providers, grouped into Connected and Available; the chosen provider, whose connection is said in words, with its sign-in, API-key or Disconnect button and its models, each with one button to add it to the picker or take it out; and Your model picker, a tinted panel listing the models in the order the picker shows them, which a grip drags (or the arrow keys move), with the built-in stub always last. Connecting a provider adds none of its models. That list is `models.enabled`; favorites from before 2026-12-10 were folded into its head when Core opened the older file. On a narrow page one column shows at a time.

Inside the two bordered boxes (the primary sidebar and the main area), the app uses no lines: spacing, soft tinted fills and the hover and selected fills group things instead, and inputs are filled rather than outlined.

## Logging

Core writes one JSON object per line to `~/.workstation/logs/core.log` through pino, owner-only, and prints info and above to its terminal.

- **Level** comes from the `logging.level` preference (Advanced tab) and changes without a restart.
- **Redaction**: fields named like secrets (`token`, `apiKey`, `code`, `cookie` and others) are replaced, and messages and errors pass through `apps/core/src/logging/redact.ts`, which hides bearer values, known key prefixes, `name=value` secrets and other long key-like strings. Request lines log the path only, never the query, which can carry a login code.
- **Errors to the browser**: an unexpected failure answers with a safe message and a short error ID; the details are in the log under that ID.
- **Rotation**: past 10 MB, `core.log` becomes `core.1.log`, and three old files are kept.

## The shell

Built on 2026-12-10 after Console's web app and the code editors VS Code and Zed, and reworked the same day from the owner's notes. `apps/web/src/app/shell.tsx` lays out the window; there is no top bar.

- **Primary sidebar** (`PrimarySidebar.tsx`, shadcn's Sidebar), a rounded box like the main area's, flush with the window's left edge and with no lines inside it: at the top, the selected machine as a dropdown with its connection, to switch machines, add one (later), manage machines, see signed-in browsers or sign out. The machine scopes everything below it: its sections, Conversations and Studios, like VS Code's activity bar. Preferences is the gear at the bottom. Mod+B toggles between icons with labels and a slim icon rail; it never hides. Its edge drags to resize it (160 to 360 px, kept per device); dragging far in shrinks it to the rail, and dragging out from the rail expands it.
- **Secondary sidebar**: the selected section's list. Conversations shows the machine's projects and their conversations; Studios, the studios to open (an empty state until studios exist); Preferences, its categories; "Manage machines", the machines. Choosing the selected section again hides the list. Core keeps one conversation, so there is one project, "General", with "Main conversation"; new projects and conversations are disabled buttons that say so.
- **Main area**: the conversation, or a Preferences page, in a rounded card. Its edges are the drag handles for the sidebars beside it. With the side list hidden, the left edge resizes the primary sidebar instead, so the primary sidebar always has a handle.
- **Right sidebar**: the inspector, empty for now; later a conversation's details, a tool call's full output, a studio's panels.
- **Status bar** (`StatusBar.tsx`): the sidebar toggles, the machine and its connection (a click shows the machines), and "Answering" while the agent works.
- **Under the message box**: the model picker (only the models added under Agents & Providers, in their order) and the thinking level, with room for attachments and modes later.

Sizes, which sidebars are open and the selected section are kept per device in localStorage. On a phone-sized window the primary sidebar opens as a drawer; below 900 px the side list and the inspector open as drawers too, one at a time. The chat follows shadcn/ui's AI Elements patterns: messages are shadcn's Message and Bubble; answers render as Markdown with code in shadcn's Code Block (highlighted by shiki, each language loaded when first needed); thinking and tool calls are lines in a Trace that open to their text, with a spinner while a tool runs and the danger colour when it failed; the message box is an Input Group with the model and thinking pickers below the text; and a Stop button calls `POST /api/conversations/:id/stop`.

**Thinking level.** Pi Durable keeps it with the conversation, beside the model (`configure({ thinkingLevel })`). `GET /api/providers` gives the level and the levels the model in use supports, from Pi's `getSupportedThinkingLevels`: just `off` for a model that does not think. `PUT /api/thinking` sets one of them; choosing a model that does not support the level moves it to the nearest one it does.

## Themes

A theme (`packages/protocol/src/themes.ts`) is an ID, a name, light or dark, and a palette of nine colours: background, window, raised, text, secondary text, accent, text on accent, borders and danger. An optional corner radius and font complete it. `themeTokens` turns the palette into every CSS variable the shadcn components read, so a theme stays small and always holds together. This follows Console's palette approach. A theme also has a success and a warning colour, its own green and yellow, for states such as a live or reconnecting connection; a theme saved before they existed gets defaults for its mode. An accent colour (`appearance.accent`, kept in the browser) can replace any theme's accent: the theme's own, one of eight (`ACCENTS`), or a colour of your own. The choice gives the hue; the theme's own accent gives the lightness and how vivid it is, so blue is soft on Nord and bright on Dracula, kept at 3:1 contrast with the background, with black or white text on it, whichever reads better. A theme whose own accent is grey takes the accent's shade as it is. The accent colours buttons, links, focus rings, switches, the selected section's icon, your own messages (a tint) and selected text, never status: connected stays the theme's green.

- **Built in**: Workstation Light and Dark, Catppuccin Latte and Mocha, Solarized Light, Tokyo Night, Nord, Gruvbox Dark, Rosé Pine and Dracula.
- **Settings** (client, kept in each browser): `appearance.theme` (same as the system, light or dark), `appearance.lightTheme`, `appearance.darkTheme`, and `appearance.customThemes`, checked with `checkTheme`: IDs start with `custom-`, colours are six-digit hex, and IDs do not repeat.
- **Appearance tab**: light, dark or the system; a card per theme to choose the light and the dark one; copy any theme to make your own, edit it (the window shows the change live, Cancel puts it back), export it as JSON, import JSON (one theme or a list), delete it.
- **Theme picker** (Mod+Alt+T, `/theme`, "Select theme" in the palette): moving through the list shows each theme; Enter keeps it, Escape puts the old one back.
- **No flash**: `apps/web/src/lib/theme.ts` applies the theme from the cached preferences before React starts.
- **Studios** will add themes through their manifest in the same `Theme` shape; not built yet.

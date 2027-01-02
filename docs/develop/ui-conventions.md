---
title: UI conventions
description: Icons, finding one's way, tabs, sizes, text, contrast, speed and drafts.
order: 19
---

How the web app looks and behaves, so new work matches. How to build controls and where shared components go is in [Development](development.md#web-ui).

## Icon first

Use text only when no commonly accepted icon exists. Otherwise a button shows its icon, with an `aria-label` and a tooltip that names the action and its key. `IconButton` takes a required `label` and does both; `components/icon-buttons.test.ts` fails on an icon-sized button without one.

Text stays in menus, in the button that commits a dialog, in answers to an agent's question, in navigation rows, and on what is open in the strip of the right side. Where a settings page is (App, This computer, a project) is also written out, because no common icon names it.

## Wayfinding

- One icon per area, the same in its navigation entry, its page header and its search results (`TAB_ICONS` in `PreferencesNav.tsx`, `tool-icons.ts` in `features/agent/switches`).
- Preferences opens on Models & providers: what agents run on. Its groups, and where a new setting goes, are in [Preferences](preferences.md).
- Every setting is found by its title in the Preferences search and the command palette.
- A recommended choice has the `RecommendedMark` icon beside it, never the word.
- An open list is as wide as its longest option, also where the closed field cuts it off: give a menu a least width (`min-w-…`), never a fixed one. It opens under its field, at the right edge of one that stands on the right (`align="end"`), so it grows into the page.
- What is chosen in a list where one thing is has the green `ChosenDot` and heavier words, never a tick. Where several can be on, each row has a checkbox. The fill of a row is only for the one the pointer or the keyboard is on.
- Only what works is shown, and nothing is greyed out. A setting that does something only in conversations on pi, or only on Claude Code, has a badge that says so (`OnlyOn.tsx`). What is for Claude Code is left out, with its section and its search result, where it is not installed. Find out in the code what a setting does on each before showing it.
- **Can use**, in the overview beside a chat, is the one list of what a conversation has: connections, folders, plugins, skills, agents and tools, ten of a kind and then the rest (`features/settings/connections/CanUsePanel.tsx`). A new conversation does not have it until its first message; its project's page has the same switches. The setup panel shows only the context and the instructions.
- Plugins, skills, agents, MCPs, hooks, tools and secrets have one Preferences page each, under Abilities. A thing made from a file shows where the file is and opens it in the editor (`PlaceLine` in `components/OpenIn.tsx`).
- A tooltip names an icon that has no word, gives a shortcut, or adds a fact that is not on screen; it never repeats the text it sits on. A text that may be cut short shows whole on hover only while it does not fit (`whenCut` on `Hint`).
- A title does not repeat the navigation. Pages do not open with a paragraph of introduction; explanations go in tooltips.

## Tabs and the two sides

The steps are plain functions in `state/window/tab-moves.ts`, tested beside them; `state/window/tabs.ts` keeps what they give, for a reload in the page's session and for the next start in the browser.

- **A tab is a project**, or Athena with the conversations of no project, or a page such as Home. A click on a project turns the tab in view into that project; with Ctrl or Cmd, or the middle button (`asksBehind`), it opens in a tab of its own behind it. A new tab, by + or Ctrl+T in the desktop app, always comes at the end and shows Home with its message box ready, so Home may be open several times; a page opened from the rail takes the page tab in view, or one there is. A project is never open twice: one that has a tab is gone to. What was open in a project is there again when it comes back, in whichever tab.
- **Left** is one conversation, the project's Lead unless it was closed. **Right** is what comes and goes: an overview first (what works now, what was made, what can be opened), then other conversations, files, artifacts, terminals, a browser, the steps of an answer. Each is an item of the strip over it (`app/tab/RightSide.tsx`). The arrow on a conversation there changes places with the left one, and closing the left one moves it over.
- **One box holds a conversation and what is beside it.** A studio is a second box, whose width the gap between them changes. The room of a studio is never taken: what opens beside it stands in place of the chat, with an arrow back. The same happens in a narrow window.
- **The projects list** is a column of its own, never over anything. The button before the chat's title shows and hides it, and it is hidden when a studio opens.
- **Two conversations in view** each take keys, files and the model picker while they are the one last used (`state/window/used-side.ts`).
- Back and forward go through the places as they were, with both sides (`features/apps/navigation/HistoryHost.tsx`). The address names a place for a link: `#/c/12`, `#/c/12?beside=14`.

## Home

- **One page for everything.** On its left are Athena's face, one line on where to start and why, her message box, and every project with one line on what it asks, does now or last did (`state/workspace/space-now.ts`) and the tokens it took in the last seven days. On its right are the cards: what needs the owner, then tasks and parked ideas, then the widgets. There is no page of projects besides it. It scrolls as one, so there is one scrollbar, at the outer edge.
- **What needs the owner costs no model call** (`features/pages/home/needs.ts`): questions first, then what stopped, pull requests, proposals and results. A question whose options say everything is answered with one press in its row; one that gives something away, carries a longer explanation or takes words opens its card in place, as in the Inbox.
- **Tasks and parked ideas** are one card with two tabs ([Tasks and parked ideas](athena-and-projects.md#tasks-and-parked-ideas)). Start goes to the Lead of the task's project, Discuss to Athena, and the words of each lead to the conversation it came from. What was finished today stays, struck through; forgetting can be undone in its toast.
- **A button that asks an agent something** (`state/window/ask.ts`) opens the right conversation with the message in its box, for the owner to send. Preferences, Behaviour and Home's menu can have it sent at once. What a studio puts in the box is never sent this way: once sent, it would count as the owner's word.
- **What is not needed at a glance waits for the pointer.** New project, a project's studio, Park an idea and Home's menu show while the pointer or the keyboard is in their part of the page, and always on a touch screen (`ON_DEMAND` in `HomeCard.tsx`). Cards have a soft fill and no border.
- **The picture** the owner chose lies behind all of it under a layer of the page's own ground, thinner at the top, so text reads on every part of it. None is one click away in Home's menu.

## Steps and answers

The chat shows what the owner wrote and what the agent answered. How it got there is one line above the answer (`transcript/TurnLine.tsx`): the time, the number of steps and, in red, how many failed, when any did. Pressing it opens **Activity** on the right side. Steps, thoughts and remarks between them would make long answers impossible to follow.

- **What is an answer** (`isAnswer` in `features/conversation/chat/steps/activity.ts`). The provider's own mark on a text counts first (`phase`, which OpenAI's models send). Without one, a text that ends the turn is the answer, and a text with a step after it says what that step is for: it is the heading of those steps in the panel. A text over 300 characters is always in the chat, whatever follows, and once shown it stays.
- **The owner's own messages** (`features/conversation/chat/transcript/UserMessage.tsx`, one for every chat) show their first 8 lines and Show more, since what they come back for is the answer. A text folds only when that hides more than two lines. A search that finds a word in the hidden part opens it. Copy, Save as a prompt and Edit stand under the bubble, so they take nothing of its width.
- **Another model** is a wavy line with the logo and name of the model before and of the new one, before the message it answers (`transcript/model-changes.ts`). It is worked out from the model each answer was written by and the one chosen now, so nothing is stored for it and no model reads it. One just picked stands at the end, and goes when the model before is picked again. Failed attempts and the thinking level draw none. The providers are named only where the model is the same. In a narrow window the names are cut, not the waves.
- **Under an answer** (`transcript/TurnFooter.tsx`) stand the model that wrote it and the tokens it took, all requests of the turn together. Its buttons are at the right of that line while the pointer or the keyboard is in the answer, and always on a touch screen.
- **While it works** nobody can know yet whether a short text is the answer, so it is not shown in the chat until the turn ends. Under the line with the time and the steps, a second one says what happens now, in the agent's words for the step where it gave some.
- **How full the context is** stands beside the + of the message box as a number (`context/ContextMeter.tsx`), and a press opens what fills it.
- **The line never shows a command.** One that says nothing of itself is named by what the agent said before it, or is "Running a command". The command is in Activity.
- **A message written while it works** stands in the chat at once, under what the agent does: On its way until the agent reads it, then Read just now. Enter sends it into the work; Alt+Enter, or the button beside Stop, keeps it until the answer is there, and Send now changes that. Take back removes either. It has no switch in Preferences.
- **Who works for a conversation** stands right above its message box (`chat/workers/WorkerTray.tsx`), one row each: its name, what it does now or, in blue, what it asks, its model and for how long. What it does is read from its own conversation again at each of its steps (`steps/use-doing.ts`), so Core sends nothing more for it. A press opens it.
- **Reports from projects** are one row where they follow each other, "Shop finished 2 tasks", and open to say what was done. One that is blocked stays open. A limit that is over is one quiet line that says until when it was.
- **Always in the chat**: questions, cards, widgets, artifacts, runs, files made to be looked at, and an error or a stop that ended the turn. When an answer was stopped before it was written, the last thing said stands in its place.
- **The panel** follows the newest answer until an older one's line is pressed. It groups the steps under what the agent said, and filters them by kind, failures first. A failed step shows the line that says why. Opened, a step has its whole input and output: what the view cuts is loaded from Core, and nothing is dropped from what is stored.
- **Time** runs from the owner's message to the end of the answer. What of it was spent waiting for the owner is said beside it in the panel. A page that was open learns when each step ended from the event `finished`, since a step is sent while its work still goes on.
- It stands beside the chat where there is room, and over it, with an arrow back, in a studio and a narrow window. There it closes by itself when the agent asks something, so that a question is never hidden.

## Narrow windows

Below 900px a list and the page chosen from it take turns, never one over the other, and so do the left and the right side of a project. An area opens with its list, choosing an item shows its page, and the arrow before the page's title (`PageStart`, which every page header draws) goes back to the list. Going to an area any other way shows its page. On a phone, below 640px, the rail lies along the bottom and the status bar shows only while Core is out of reach.

## One place for each fact

- What needs the owner is one list (`useNeedsYou`): the Inbox, the badge of Home on the rail, the count in the status bar and the card on Home, which adds pull requests whose checks are over and unread results of Athena and the Leads. What other conversations found stays in the Inbox (`isForHome`). The status bar leaves its count out on Home. Not today puts one off until tomorrow, everywhere (`state/workspace/not-today.ts`).
- The status bar has agents and systems on its left (what runs or waits, an update under way), what is on screen in its middle, and what is measured on its right: how much is used of every plan, by each provider's account nearest to full, the tokens of today, and the computer's processor and memory.
- Git, for the folder that the conversation in view works in, is in the middle of the status bar (`app/status-bar/GitGroup.tsx`), since the chat's title row goes when a studio covers the chat: the branch, what is not committed or pushed, and the owner's pull request from it. Of two conversations side by side it is that of the one last used. The page asks only while it is visible: for the branch every three seconds, which does not look at the files, for the rest less often, and Core asks GitHub once a minute at most. It stands in the middle of the window whatever is beside it (`middle.ts`); in a narrow one the pull request goes first, then the counts. A press on the branch opens the worktrees and branches (`BranchList.tsx`), upwards. What Core refuses to switch stands under the list in its own words, and nothing asks before a switch but an agent at work in the folder.
- What a conversation or a project is doing is one dot at the right end of its row, and the same dot in tabs, on Home and in the status bar (`StatusIcon` with `dot`): grey and breathing while it works, blue when it needs the owner, nothing otherwise. A project's dot stands for all its conversations, and blue goes before grey (`state/workspace/space-state.ts`). With less motion asked for, the grey one is steady. A conversation in the list says "needs you" in blue words instead of the blue dot. A failure keeps its red mark on the conversation, the tab and Home. The row's button takes the dot's place on hover and keyboard focus.
- That something finished and was not opened is said only of Athena and the Leads, also in blue (`isNews` in `state/conversations/run-state.ts`). They start many conversations the owner never needs to open, so the others say nothing.
- The computer's load is in the status bar and its pop-up, and nowhere else. It is one line that glides (`LoadLine.tsx`, drawn by `glide.ts`) through the readings that Core really made, one reading late, so that its next bend is known before it is drawn. Nothing is made up between them, and a gap in the readings is a gap in the line. It stands still with less motion asked for, and nothing is drawn while the page is hidden.
- How full something is has one scale for processor, memory, plans and context (`lib/level.ts`, colours `level-1` to `level-3`): plain below 70%, yellow from 70, orange from 82, red from 92. It is a number in that colour, not a bar or a ring.
- A subscription shows how much of it is used, never what is left, and `SubscriptionShare` draws it everywhere. Cost is always said to be at list prices, because a subscription bills its own price.
- A row that names a thread, a project or a schedule opens it.
- What a live task does is said in the owner's words by `features/conversation/tasks/task-text.ts`, never with the engine's names for its phases and states.

## Telling the owner something

- What came of an action the owner just took, or happened elsewhere meanwhile, is a toast: `notify` in `state/news/notice.ts`, drawn by `app/news/Toasts.tsx` over the foot of the window on the right. It has one action at most. It goes after 8 seconds, or stays (`stays`) while it needs the owner.
- News nobody asked for (a conversation asks something, fails or finishes; a new version waits for a restart) goes through `tell` in `state/news/notifications.ts`, which follows Preferences, Behaviour: in the app, on the desktop, both or neither. With both on, a toast comes while the window is in front and a notification of the computer while it is not. It says who and what: the question itself, why it failed, or how the answer begins (`lastAnswer`), never only that something ended. A conversation on screen tells nothing while the window is in front. A piece of work is told once: Core marks an answer as `quiet` when another agent is told and goes on from it, or when work handed out for the same request still runs (`conversation/usage/answer-news.ts`).
- A toast is never the only place. News stays under the bell in the status bar (`app/status-bar/Notices.tsx`, `state/news/notice-list.ts`), with the same button, until the owner clears it, closes its toast, opens what it is about or answers it. A version that waits stays there also when its toast is closed. The bell is what happened, the Inbox what needs the owner: clearing a question or a failure under the bell leaves it in the Inbox.
- What another program did that agents here will notice is news too: `app/news/SkillNews.tsx` tells which skills were added to the folders that programs share. What was there at a browser's first look is not told.
- A toast's time stands still while the window is not in front. A question's toast stays until the question is answered or opened.
- Work that runs and cannot be measured, such as an update, shows the turning `Spinner` in place of its icon wherever it is named. Icons that turn while work runs also turn with Animations set to Reduced: standing still, they would say that nothing happens.

## The same icon for the same action

| Action                          | Icon                          |
| ------------------------------- | ----------------------------- |
| Send, stop, continue            | `ArrowUp`, `Square`, `Play`   |
| Send after this answer          | `ListPlus`                    |
| Withdraw, close, remove an item | `X`                           |
| Delete for good                 | `Trash2`                      |
| Back to the default             | `RotateCcw`                   |
| Undo unsaved edits              | `Undo2`                       |
| Look again                      | `RefreshCw`                   |
| Try again                       | `RotateCw`                    |
| Edit, copy                      | `Pencil`, `Copy`              |
| Branch                          | `GitBranch`                   |
| Settings of a project           | `Settings`                    |
| Import, export                  | `Upload`, `Download`          |
| Disconnect, sign out            | `Unplug`, `LogOut`            |

## Sizes

- Icons are 18px in the main navigation, 16px in buttons and text, 14px in dense rows.
- Icon buttons are 28px and primary controls 32px.
- Spacing goes in steps of 4, 8, 12, 16 and 24px. Rows of one list share a height, and sections are 24px apart.

## Text

Three levels only: `text-foreground` for content and names, `text-foreground/80` for section headings and supporting facts, `text-muted-foreground` for hints and counts. Headings are in sentence case and semibold, never small grey capitals. A setting's description is one line, with the whole text on hover.

## States and contrast

A selected row has the raised fill, hover the same fill weaker, keyboard focus the ring, and a disabled control half the opacity. A toggle shows its state with a raised fill and `aria-pressed`.

Every theme meets WCAG AA: 4.5:1 for text and 3:1 for the accent, the focus ring and status colours. `themeTokens` raises colours that fall short, in the owner's themes too, and `packages/protocol/src/settings/themes.test.ts` checks every built-in theme with every accent.

## Quick

- What a click will show is read while the pointer rests on the button (`lib/read-ahead.ts`): a conversation's row (`threadButton`), an area of the rail, a page of Preferences. A new row or page that opens something does the same. Only read this way what may be read freely: pointing never starts a program, wakes a studio, marks something as seen or costs tokens.
- A page that is opened again within a minute shows its last answer at once and reads it anew (`lib/kept-answers.ts`, behind `useFetched`). Every change made from the page forgets what was kept.
- The studios used last stay loaded out of sight ([Studios](studios.md#quick-to-open-and-there-when-you-come-back)). To bring in all icons by name, import `every-icon`, never `lucide-react` as a whole: that would put every icon in the code each page loads first.
- Nothing that takes longer than a frame or two runs in the page itself: Home's places are painted in a worker, and a language's first highlighting waits for a quiet moment.
- No live blur anywhere (`backdrop-blur`, a `blur` on a picture), which can be drawn anew in every frame. Behind a dialog or a side panel lies a plain dark layer. The picture behind Home is as sharp as its file, under a layer of the page's own ground, and the welcome's lies under a plain dark one. Where a blurred background is wanted, use a picture that is blurred already.

## The coordinator's face

At the top of the Projects list and in its title bar the coordinator has a face that reacts (`components/faces/LiveFace.tsx`). The rules that keep it alive without making it a distraction or a load:

- **Every movement answers something true**: the pointer in the list, a step of its work, a question for the owner, being opened. Nothing plays in a loop, so work that stands still looks it. The one movement of its own is a single blink a few seconds after the owner did something.
- **At rest it costs nothing.** Only transforms move, each once, and no timer runs while nobody is there.
- **The line under its name says what the face means** (`coordinator-mood.ts`), so nobody has to read a face. It sleeps when it has not been opened in this browser for a day and has no news.
- **One short row of faces** (`FacePicker.tsx`) serves the coordinator, agents and the first run: one for each clearly different shape, picked with a click. A face is stored as its seed, a word that only the drawing reads: it says nothing of how the agent is.
- **It works with every face.** The parts are the style's own drawings (`face-parts.ts`), and a mood picks among them (`face-moods.ts`). DiceBear's own animations are endless loops, so they are not used.
- With less motion asked for, by the system or in Appearance, the expression still changes and nothing moves.

Other agents keep the still `Avatar`: only one face in the list is alive.

## Checking a change

Look at the page itself, in light and dark: see [Workstation Dev](development.md#workstation-dev).

## Drafts

What the owner types and has not sent or saved is kept until it is sent, saved or cleared: going elsewhere in the app, a reload, an update and closing the window lose none of it. `state/drafts/drafts.ts` does this for every box, so do not keep a longer text in a `useState` of its own.

- **Messages** (`state/drafts/message-drafts.ts`). Every conversation has one draft, whichever box shows it: the chat, a pane beside it, or a studio's pill. Home and the new conversation have one each, and the new conversation keeps its draft when its project changes. A message that Core refuses goes back in its box, with its files.
- **Question cards** keep what is picked and written under the call that asks, so a card half filled in the Inbox is the same in the chat. Nothing is sent before Submit.
- **Dialogs and editors** with a longer text open as they were left (`useFormDraft`). Closing keeps, Cancel forgets. A draft counts only while what it changes is as it was, so an old one never brings back what was changed elsewhere since.
- **Texts saved as the cursor leaves** are also saved when the page goes first (`useSavedText`).
- **Never kept:** a password, a key or any other secret, and what is typed in a search box.

Drafts stay in the browser or desktop app they were typed in. Texts are in `localStorage`, written a moment after the last key. Pictures and files are in IndexedDB, as `localStorage` holds about 5 MB; one that no draft names is cleared away after a day.

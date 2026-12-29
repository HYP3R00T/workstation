# Why it is this way

Reasons behind choices that somebody might make again, with what was looked at. How things work now is in the [developer pages](../develop/development.md).

## A browser of our own for agents

On 23 December 2026 we compared it with agent-browser 0.45.1 and Playwright CLI 0.1.27, each with the installed Chromium 159 on the same small page with three planted faults: buttons that overlap, a script error and a failed request.

| | Ours | agent-browser | Playwright CLI |
| --- | --- | --- | --- |
| Memory with one page, of which its helper | 370 MB, 0 | 450 MB, 14 MB | 447 MB, 112 MB |
| Memory with three pages in one browser | one page only | 470 MB | 495 MB |
| Start | 0.2 s | 0.3 s | 0.7 s |
| One look | 24 ms | 10 ms | 270 ms |
| The page as text, faults included | 676 letters | 782, faults apart | 1242, faults apart |
| Finds the overlap without a picture | says so | no | from the boxes |
| Runs beside Core | no | a helper that opens a port for each session | a helper |
| Asks what is under the pointer | yes | not documented | not documented |
| Licence | ours | Apache-2.0 | Apache-2.0 |

Both are good, and both can use the installed Chromium. We kept ours because it needs no program beside Core and no open port, stays under our memory limit and fence, and can say which element the owner points at. From agent-browser come the short refs and telling only what changed, and from Playwright the boxes and refusing to click what is covered.

## Electron for the desktop app

Tauri held 15 to 50 MB less on the owner's computer, scrolled less smoothly and took twice the processor while answers came in. The owner chose Electron.

## The changelog from written notes

Until 0.2.0-dev.15 git-cliff made the notes from the subjects of commits. Those describe the code, not what a person gets, so the lists were long and technical. The owner chose written notes on 2026-12-29, and curated ones for stable versions.

[Changesets](https://changesets.dev) makes the versions and the changelog. pnpm has the same kind of files built in, gives the same versions, and was built first; the owner chose Changesets the same day, as the established tool. A `fixed` group for all packages would write a changelog in each, so the notes name only the root package, and our own code gives the others its number. Its bot and its action for GitHub are not used: agents write the notes as part of their work.

Stable versions are written like the changelog of [pi](https://github.com/earendil-works/pi/blob/main/packages/coding-agent/CHANGELOG.md), which the owner finds very good: the new features first, each with a link, then short lists.

## Preferences

The owner settled the [groups and pages](../develop/preferences.md) on 2026-12-26, after three mock-ups to click through, and the [abilities](../develop/abilities.md) with them. The name "This browser" for App said how a setting was stored, not what it was for.

## Few tools with several actions

Until 2026-12-25 Athena had 17 more tools. Tools about one thing became one tool with actions, because each tool costs room in the prompt of every request.

## MCP servers

The owner turned them down on 2026-12-13 and asked for them on 2026-12-22, for each project and studio.

## No page of learned changes

A page showed them with a way back until 2026-12-25. It went because the owner did not read it. Athena reads them and undoes one when asked.

## The window with tabs

The owner chose [tabs and two sides](../develop/ui-conventions.md#tabs-and-the-two-sides) on 2026-12-27, from a page to click through. The day before they asked for steps and thoughts to leave the chat, because they had made long answers impossible to follow.

## The coordinator's face

Choosing shape, eyes and colour apart was tried and was too much. One short row of faces took its place.

## Studios

- **No package of large parts for screens,** such as a board and a calendar. There was one. It made studios look alike, and no studio used it.
- **A studio's data is not read before its screen opens.** The question goes out about 60 ms after the click, and Core cannot know which routes a screen will ask.

## A command on another computer, not a whole environment

pi has `pi-env`, which puts a conversation's whole environment on another computer. It is not used: it installs a service there, and moves every file and command instead of the heavy one.

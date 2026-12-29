---
title: How artifacts work
description: 'Pages agents make to look at: their versions, what is kept, and how they are shown.'
order: 16
---

How to use it: [Mock-ups and documents](../use/artifacts.md). This page is about how it is made.

An artifact is a page an agent makes for the owner to look at and talk about before anything is made for real: a mock-up, two designs to choose from, slides, an explanation, a document. It is temporary and in no project's folder. A widget lives on Home, a studio is an application, and a card is a line or two in the chat; an artifact is none of these.

## The round

1. The agent writes one HTML file, or a Markdown file for a document, in the conversation's scratch folder and calls `show_artifact` with its path. The skill `artifact` says how to make a good one.
2. Core copies the page, and the app shows it beside the chat. The agent gets a picture of it and what looks broken at desktop and phone size.
3. The owner uses it, points at a part and says what to change. What was pointed at goes with the message, as from a studio's screen (`features/apps/studios/selection.ts`).
4. The agent changes the same file and shows it again. That is the next version, and the open page changes to it.

The tool and the skill are the same whether agents run on pi or on Claude Code. Claude Code has an Artifact tool of its own, but it publishes to claude.ai and is off where Workstation runs it.

## What Core keeps

`artifacts/<id>/` in the owner's folder holds `artifact.json` and for each version its page and picture (`apps/core/src/apps/artifacts/artifacts.ts`).

- **Which one it is** goes by the file it was read from. The same file is the same artifact, also from another conversation, which it then belongs to. A file that did not change makes no version and is only brought up again.
- **Where a file may be:** where the conversation works or keeps its files. It must be HTML or Markdown and under 5 MB. The newest 50 versions are kept.
- **Going back** makes the older version the newest one, so nothing is lost. The agent's file goes back too, unless the agent had gone on with it, and the agent is told with the owner's next message.
- **Deleting.** One that nobody kept goes 30 days after its last change. Core looks when it starts and every six hours. Deleting a conversation leaves its artifacts, which then open beside the list of artifacts.

## The page

It runs in a frame as other code of agents does ([Safety](safety.md#the-page)): an origin of its own, no network, no sign-in. Its forms reach its own scripts and send nothing. Core adds one small script, which tells the app what the owner points at and that Escape was pressed (`apps/artifacts/page.ts`). A page that sets no background stands on white, also when the app is dark, since it is its own page and not a part of the app.

**A document** is Markdown, kept as the agent wrote it and laid out when it is shown (`documentPage`), light or dark as the app is. HTML in it is text, so no code of an agent's runs, and what it links to opens in the browser. In a page of HTML such a link does nothing: its address could carry out what the page holds.

**Save as PDF** prints the version in the browser that Core uses for agents. Paper is A4 unless the page names its own, as slides do.

## In the app

- **Beside the chat** (`features/apps/artifacts/ArtifactPanel.tsx`), about half the window wide. It opens by itself the first time and when the agent brings one up again. A new version of one the owner closed opens nothing.
- **In the chat** a card stands where it was shown, one for each answer. Pressed, it opens that version.
- **Artifacts**, a page of its own in the command palette, lists all of them. Choosing one opens the chat it came from with it beside. The overview on the right side lists those of its project.
- **Never over the whole window.** It stands beside its chat, or beside the list of artifacts when its chat is gone. In a studio it takes the place of the chat, with an arrow back, and the studio stays beside it.
- **On a narrow window** it takes the place of the chat too, or slides over the list of artifacts and leaves a strip of that in sight. It never opens by itself. Pointing at a part goes back to the message box.
- **Build it in the project** writes the message and leaves sending it to the owner.

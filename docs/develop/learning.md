---
title: How learning works
description: Notes after a turn, reviews of past work, proposals, and whether a change helped.
order: 10
---

How to use it: [What agents remember](../use/memory.md). This page is about how it is made.

How Workstation gets better at working with its owner, and how the owner stays in charge of it. The code is `conversation/learning/learning.ts`, and `work-review.ts`, `memory-review.ts` and `proposals.ts` beside it. Its switches are in Preferences, Conversations.

## What it does

- **After a turn** of Athena or a Lead, the learning model reads it for facts worth a note. A note is kept at once and waits in the Inbox, where it is kept or undone. Dropping one waits for a yes.
- **A review of past work** reads what was said since the last one (a week at most), what the owner corrected more than once, which calls keep failing, and the texts agents work by. It proposes at most three changes: a note, a passage of a skill, an agent or Athena's instructions, or a new skill. It runs every day or week only when the owner switched that on, and otherwise when they ask Athena (`admin_review`). With nothing new said, no model is asked.
- **A repeated correction.** The second time the owner corrects the same thing, the agent they are talking to offers to make it stick ([Agents](agents.md), Habits).
- **Repeated work.** When the owner asks for the same in three conversations within a month, a card in the Inbox offers to make something of it. Yes starts a conversation with the message on the card, in which an agent picks between a skill, a tool, a hook and a workflow and says so first. There is one offer at a time and one a week at most. One put off can come back after two months, one turned down for good never does. Where a decision model is connected it says which requests are the same work, so other words count and "delete the report" is not "write the report". It is asked in one call, and not again until something new was said. Without one, requests are the same when they share most of their words (`requestsIn`).

What agents run again and again is not offered: most of it is ordinary, such as looking at a repository's state.

## Proposals

A review changes nothing. Each proposal is a card in the Inbox with the exact text that goes and comes, and a yes makes that change and no other. When the text was changed in the meantime, it fails and says so. What was turned down is not proposed again.

A review writes only to the owner's own folder and to Core's settings, never to a project's folder. So nothing private from a conversation can end up in a repository. Something with a saved secret in it is not proposed. A tool or a hook runs code, so a review does not write one.

The newest hundred that were decided stay in the store, with what they changed and why. No page shows them: Athena reads them with `admin_review` (list, all). When the owner asks for it, Athena undoes one (undo): only a learned change that still stands, and only while the message being answered is the owner's. It stays in the list as reverted. `POST /api/proposals/:id` (undo) does the same for a client.

## Whether it helped

Corrections and failures are counted in code, not by a model: corrections by the words they share, failures by the call. A change remembers what it was made for, and Core counts how often that came up in the days before the change and in as many days since. A change that did not help makes its reason open for the next review.

This is a count, not a proof: fewer corrections can also mean that less was done.

## What is remembered

It is all in files in the owner's folder: Athena's notes, which only Athena reads; the topics in which Athena wrote something down at length; and each project's notes, which every agent in that project reads, and which the project's page shows too. No page lists the rest: the owner asks Athena what is known, has a line changed or dropped, or has the file opened in their editor (`admin_self`, open).

What is private about the owner stays out of projects: every agent is told so, a project's notes are in the owner's own folder and never in its repository, and Athena's notes are in no other agent's instructions.

## The model

Learning has a model of its own in Preferences, Models & providers. Left empty it is the lowest-priced small model of the owner's accounts, from a subscription before a paid key. It is off when the background model is off and none was picked for it. What it costs counts in the usage as `background: notes` and `background: learning`, and it stops at a spending limit.

---
title: Checking the work
description: See what an agent changed, undo it, and find out how it got there.
order: 4
---

## What changed

Workstation looks at the folder before and after each step that can change files. So the list of changes is right even when a command made them.

The card under an answer opens the list. Read each file line by line, undo one file or all, and do it again if you change your mind.

- A file is put back only while it is exactly as the agent left it. One that changed since stays as it is, and the list says so.
- It works without git, and never touches your repository's history or index.
- Copies are kept for two weeks.

Files that the project ignores and files over 10 MB are left out.

## The branch you are on

The middle of the status bar, at the foot of the window, names the git branch of the project in view, also while a studio is open. It is the branch of the folder that this conversation really works in: for a worker with a copy of the repository of its own, the branch of that copy. It follows within seconds when the branch changes in a terminal or an editor. Rest the pointer on it for the folder. Without a branch checked out it shows the commit, and for a folder without git nothing.

Beside it stands what is not finished there, each only when there is some:

- how many files are changed and not committed;
- `↑2`, commits you have not pushed, and `↓1`, commits you have not pulled. Git knows about new ones only after a fetch;
- your open pull request from this branch, with a mark when its checks run, passed or failed. Press it to open it on GitHub. This needs the GitHub CLI, signed in with `gh auth login`, and may be a minute or so behind.

## Review a branch

A press on the branch in the status bar, or `/review` in a conversation, shows all that its branch changes. Write a comment on a line, and your comments go into the message box, ready to send to the agent.

## How it got there

The chart button under an answer shows every request to the model and every step, with the time and tokens each took.

**Activity** shows what is running now, what ended, and errors. **Record**, in Activity, lists every command and tool call of every agent: when it ran, how it ended, and which yes of yours allowed it. No agent can change or remove a line. Only the oldest go, after some 200,000.

## Keep versions of your folder

With **Keep versions** on (Preferences, System), what agents change in `~/Workstation` is committed to git after each answer. Nothing is pushed.

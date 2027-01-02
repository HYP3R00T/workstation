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

### Switch to another branch

Press the branch in the status bar. The list that opens has the repository's worktrees, which are its copies in folders of their own, its branches with the current one first, and the branches of remotes that you have no copy of yet, each with how long ago its last commit was. With many of them there is a field to find one. The arrow keys and Enter work too.

- Press a branch, and the folder of the conversation in view is switched to it. One of a remote becomes a branch of your own that follows it.
- Press a worktree to go to the conversation that works in it. When none does, rest the pointer on its name to see where it is.
- Review changes, when there are any, shows [what the branch changes](#review-a-branch).

Work that is not committed is never lost. Changes that do not get in the way come along to the other branch. When they do, nothing is switched, and the list says which file it is about. The same goes for a branch that is open in another worktree, which git keeps in one place at a time, and for the workers' own copies, which stay on their branch. While an agent works in the folder, the list says so, and a second press switches all the same: the agent then goes on with the other branch's files.

Only you can switch a branch here. Agents work with git in their own commands, as before.

## Review a branch

Review changes in the list that opens from the branch in the status bar, or `/review` in a conversation, shows all that its branch changes. Write a comment on a line, and your comments go into the message box, ready to send to the agent.

## How it got there

The chart button under an answer shows every request to the model and every step, with the time and tokens each took.

**Activity** shows what is running now and what was done. Open an answer there for every command and tool call in it: when it ran, how it ended, and which yes of yours allowed it. **Outside any answer**, at the end, has what hooks, widgets and studios ran, and what you allowed or changed. No agent can change or remove a line. Only the oldest go, after some 200,000.

## Keep versions of your folder

With **Keep versions** on (Preferences, System), what agents change in `~/Workstation` is committed to git after each answer. Nothing is pushed.

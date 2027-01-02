# Changelog

## 0.2.0-dev.23

### Minor Changes

- 474123e: You can dictate a message. Switch Dictation on at the first start, or in Preferences, Models & providers, where you also download its speech model, 477 MB once, and can delete it again. You are told when it is ready. Then click the microphone in the message box, speak, and click it again: what you said is in the box for you to check and send. It works with Claude Code and every other model, in English, and nothing you say leaves your computer. It runs on your graphics card when that is quicker, and Preferences says what the last dictation ran on, with a Test button to check.
- 30ef250: Activity and Usage are one page now, and it is back at the left, with a dot while something works. At the top is what runs at this moment, who asked for it, what it does, and on which model and account. Below is what was done, with its tokens: filter it by time, project, model, account, who started it or what failed, and search in it. A graph in colours shows what each day went to. Group the work by project, conversation, model, account, who started it, or day, and open a row for what belongs to it: a project's conversations, a model's accounts, a schedule's runs, and at the end an answer with the commands it ran. Each answer now keeps the account it ran on. Older ones say "account not recorded". Beside it are your plans, one for each account, with the tokens of each, and your computer: its system, processor, graphics card, memory and disk, what it does now, and the programs sorted by CPU, memory or disk use as you like.

### Patch Changes

- ab4e724: Activity no longer lists helpers that finished long ago as running. Only what really works now is there.

## 0.2.0-dev.22

### Minor Changes

- ddc1b0d: With several accounts at a provider, choose the one that answers under the models in the model menu, for one conversation or for new ones. Two conversations can work on two Claude accounts at the same time. **Plans** in the status bar shows how much of every account's plan is used.
- 3ce7005: The status bar is calmer: processor and memory are lines that glide with every reading, and the plan, the tokens of today and the load are plain numbers that turn yellow, orange and red as they fill up.
- 8543f06: When you ask that no agent ever changes a folder, the hook an agent writes for it can follow an example that still lets ordinary shell commands through. The agent is told to try both, to tell you what could still get past it, and that a folder outside every project is held more firmly.
- b294727: Agents look at the code, file or log itself before they answer about it, not only at a document that may be out of date, and search before they say that something is missing. On pi they also change only what the task needs and write code like the code around it.
- 29affd7: When you ask for the same thing again and again, or say that something must always or never happen, every agent offers once to make it stick, and picks what fits: what is there already, then a hook or a script, which cost nothing to run, then a skill or an agent.
- 1d2df02: A conversation is easier to read: above an answer stand its time, its steps and what failed, under it the model and the tokens it took, and the message box says how full the context is as a number.
- 452519d: Above the message box you see who works for a conversation, one row each: what it does now or what it asks you, its model and for how long. Tables in answers have only lines between their rows, and the list of conversations is calmer.
- 9cd640a: Home says in one line what each project asks you, does now or last did, and how many tokens it took this week. Its cards are softer, and buttons you rarely need show when you point at their part of the page.
- dbe6eb3: Agents know better which tool fits: each one tells them what it does, when to use it, when something else is better, and where it stops. So fewer wrong turns, such as a file replaced where one line had to change.

### Patch Changes

- a2d2ecd: When you delete a project, its schedules go too. They used to stay and fail, as the place they ran in was gone.

## 0.2.0-dev.21

### Minor Changes

- b7d0d4b: Each conversation and project can run on Claude Code or on pi: pick any model, all are in one list, and it decides. The switch for everything is gone. What you have keeps the model it ran on.
- 0b99b5e: Your hooks also run in conversations on Claude Code, at the same moments as on pi.
- 47bb094: A line in the chat shows where another model took over, and which one answered before. It is there as soon as you pick one.
- 855c000: Helpers work the same on Claude Code as on pi: each has a conversation you can open, can use your tools, connections and any model, and keeps to your limits on number, time and tokens. A helper on pi now also has the secrets of its project.
- 845433f: When you pick a model that would leave a conversation without something it uses, such as your Claude account's Gmail, you are told first, and so is the agent. A tool or model that an agent's file names and that is not there shows in words at the top of its conversation.
- 2280fcf: A long conversation that goes from Claude Code to a model of a provider goes on from a short account of what was said, instead of being sent whole.

### Patch Changes

- 49d5a30: When a conversation goes on in a new session, what it is told of the time before is no longer shortened where there is room for all of it.
- 3779682: After a summary on pi and other providers' models, an agent still has the skills it was following, knows which files it worked on, and knows what it left running.
- 37419b4: After a summary on Claude Code, by `/compact` or by itself, the skills in use, the files worked on and what still runs are there again, as they already were with other models. A command that a `/compact` ends is no longer lost without a word.
- 1d6cc4d: A new conversation in a project that has its own model shows that model in the message box before you send, and a model you pick there is the one that answers. Changing the model keeps the thinking level you saw.
- ea355d8: A provider's models show once Workstation is back from a restart, and no longer look like an empty list.
- 1edcde8: When an agent asks for several steps at once, those that change something run one after another in the order it gave, so a command no longer runs before the edit it was meant for. Reading files and starting agents still go side by side.
- be2af9e: On pi and other providers' models, a changed note or status is sent by itself, and no longer all the instructions with it. So a long conversation reads less again at each message.
- bfe53e8: An opened helper shows its task as the title, no longer a line of code in front of it.
- 7afd7bc: An agent that reads or changes a file in a subfolder now also gets the instructions in the AGENTS.md files on the way there, with Claude Code and with pi.
- 8f9df6d: When another program goes on with a conversation, what was said before reaches it once and with who said it. Nothing quoted there, such as a web page, can pass for a message or a yes of yours.
- 436c203: `/compact` works right after you go back to Claude Code in a long conversation. It said that there was too little to summarize. A line in the chat now tells you that the agent goes on from a shorter account. A summary of a single long message now makes room on Claude Code, too.

## 0.2.0-dev.20

### Minor Changes

- c8660de: A dot at the right of each project shows what goes on in it: grey and breathing while it works, blue when it needs you. Conversations have the same dot, and Athena too. A conversation that finished and was not opened is no longer marked, only Athena and the Leads are, so the board has no column for new results and the menu no "Mark as unread".
- 4a6c3fe: Workstation tells you when another program adds skills to the folders that programs share, as an app may do when you install it. Agents here can use such skills at once, and the news leads to the page where you can switch them off.
- 10ab019: A project shows the logo or favicon from its own folder as its icon, until you choose another icon or a colour.
- f925553: The middle of the status bar shows where your code stands in a project, also while a studio is open: the git branch, how many files are not committed, how many commits are not pushed or pulled yet, and your open pull request on GitHub with its checks. It is about the folder that the conversation in view works in, and follows when something changes in a terminal or an editor. Press the pull request to open it, or the branch for a list of all branches and worktrees: press another branch to switch to it, or a worktree to go to the conversation that works there. Work that is not committed is never lost, and you are told first when an agent is working in the folder.
- a1f8784: Setup and New project offer the folders you worked in lately with Claude Code, Codex and other programs, so that a project takes one click. It goes by where those conversations were held, never by what was said, and nothing is added until you choose it.
- 80faada: Personas and specialists are both simply agents now. An agent has a role, its abilities and, if you want, a schedule: open one of yours in Preferences, Agents, to have it start by itself and tell Athena what it finds. Your agents, their schedules and #name work as before. Athena's own persona.md is now called role.md, and is renamed for you.

### Patch Changes

- d592e03: Needs you on Home no longer lists results that other conversations found: they stay in the Inbox. It keeps questions, approvals, what failed, and results that came to Athena or a Lead.

## 0.2.0-dev.19

### Patch Changes

- 7709c17: Enter picks the highlighted skill, agent or file from the list over the message box again, instead of sending what you have typed so far.
- 50ff2b7: The Android app scans the code with its own camera screen. It works without the internet and without anything from Google Play services, asks for the camera only when you press Scan the code, and says why when the camera does not open.

## 0.2.0-dev.18

### Minor Changes

- 558b3d2: A schedule can tell you only when there is something. A run that finds nothing new is listed under its schedule and does not show up in your Inbox, as a notification or as unread.
- 98c53ef: Give a project's worker copies what git leaves out: name files such as .env and one command such as pnpm install under New worktrees in the project's settings. Each copy is made ready before a worker starts there, and the worker is told what was done.
- b190b91: Connect a phone by scanning a code. Preferences has a new page, Connect a device: turn on your home network, Tailscale or both there, and see and sign out every device.
- e5c61ad: A schedule leaves a run out while its last one still works, and says so. Files, mail and issues that come meanwhile go into the next run. A schedule that repeats can also end by itself, after a last day or a number of runs.
- 11a922d: Report a problem in Preferences, System, or `workstation report` in a terminal, shows what helps to find it: your version, your system and the last errors, without keys, folders and addresses. Read it, copy it, and open the form on GitHub from there. Nothing is sent by itself.
- 7248095: Athena is more of an assistant: she looks into your projects before she answers or asks, finds out why something fails, tells you what to do next and what can wait, and offers a schedule, a skill or a studio when you do the same again.
- e2cf878: The Android app walks you through connecting, scans the code, and then finds your computer by itself: over your home network when you are there, and over Tailscale everywhere else.
- d55e530: An agent that may only read can now see what is in a folder.
- ffe53f3: Athena can lead a team. When something needs watching, such as your mail and calendar, she suggests a specialist: an agent with a name that looks at set times, remembers what it saw and reports to her. It starts with your yes, and you hear only what matters. Home and the list of conversations show them under Team.
- 7d9ffd3: Workstation can be installed from a .deb or .rpm package, without a terminal. After that it updates itself as before.
- e3ae4f6: `workstation phone` connects your phone from a terminal: it sets up Tailscale, asks about your home network and shows the code to scan. `workstation phone off` closes both again.
- 8c4719f: An agent can have skills, tools and connections of its own. Put them in its folder, beside its file, and no other agent gets them.
- 893b17c: Agents can read what you said in Codex, Claude Code, pi and Antigravity on this computer, and in copies of your Claude and ChatGPT chats. Ask what you decided there, or have Athena learn from it. A card asks you first, and each program has a switch in Preferences, Tools.

### Patch Changes

- b523bfd: Learning after a turn keeps fewer and better notes: no more rules made of one request, no state of work that is soon out of date, nothing that is in a project's files already.
- 7248095: Agents know the date and time of your messages, and new conversations think at medium instead of not at all until you choose a level. With many projects, Athena no longer loses sight of your tasks and open questions.
- a7ed4db: A new studio starts with tools that let an agent read its list and tick what is on it, so you can ask about what a studio shows from the start.
- f07acdd: Past conversations from other programs: a large history is searched about five times as fast, a big ChatGPT or Claude export no longer slows Workstation down, and nothing is passed over when a piece is long or a program is still writing.
- 180be0a: Schedules say when they run in words, such as "Every day at 08:00", in place of a cron rule.
- a39c77c: One of Athena's specialists reaches only the connected services its file names, such as the search in your mail without the sending. On Claude Code, what an agent's file rules out now also counts for connected services, and the card that starts a specialist says in plain words what it may use.
- 1eb1de7: Workstation tells you once when a piece of work is done, with what was done, instead of once for every worker that had a part in it. Questions and failures still tell you at once.
- c316fa1: The list of what Claude Code is connected to is complete: services of your Claude account, such as Gmail, answer later than the others and could be missing, so you could not see or switch them off. The list now fills up while they answer.
- d2a32c0: Athena can have a studio do something from anywhere: she hands it to the studio's project, and tells you what came of it.
- 700272f: An agent that helps on the side now has the skills in its own folder too. On Claude Code, a tool of a connected service that its file rules out is now refused to it.
- ab0458a: An agent that may use only some tools now stays with them: its helpers get no more than it has, and a project's worker that plays an agent keeps to that agent's file. One of Athena's specialists starts only with your yes, stops looking when you archive its conversation, and tells her what it found only once it is done.
- cbc22ca: A worker with a copy of the repository of its own stays in it, also when its task names files in the project's folder.

## 0.2.0-dev.17

### Patch Changes

- b87fce6: Every new version now comes with the Android app too. It joins the other files on the release page a few minutes after them.

## 0.2.0-dev.16

### Patch Changes

- adf2bfb: What's new says in plain words what changed for you, in place of a long list of technical changes.

## 0.2.0-dev.15

What this dev version and those before it brought is under [Releases on GitHub](https://github.com/HYP3R00T/workstation/releases).

## 0.1.0

The first version, from before there were releases. Its notes are in [this file as it was then](https://github.com/HYP3R00T/workstation/blob/040e0e97/CHANGELOG.md).

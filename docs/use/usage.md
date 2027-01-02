---
title: Activity and spending limits
description: See what your agents do and use, and set a point at which work waits for you.
order: 7
---

## What is running

**Activity**, the third icon at the left, has a small pulsing dot while something works. At the top of the page is each piece of work: what it is, who asked for it, what it does at this moment, the model and the account it runs on, its tokens and its time. Work that waits for you is in blue. Point at a row to stop it, or stop everything.

Helpers that an agent started are folded into its row. They belong to that work and end with it.

## What was done

Below is the finished work of today, 7 days, 30 days or all time, with its tokens. Narrow it by project, model, account or who started it, to what failed, or by a search in the work and its commands. Every filter counts for everything below it. The graph is coloured by what you group by. Point at a day to see what it went to, and click it to see only that day. A colour stays with its project, model or account. What is not among the biggest five is gray.

Group it by project, conversation, model, account, who started it, or day. What a row opens to depends on what it is:

| Row | Opens to |
| --- | --- |
| Project | Its conversations |
| Conversation | Its answers |
| Model | The accounts it ran on, and the projects that used it |
| Account | Its models and projects |
| Started by you | Your conversations |
| Started by a Lead, Athena or another agent | What was handed out, by project |
| Started by a schedule | Each schedule, with when it runs next and how the last run went |
| Day | Its projects with their conversations |

Open an answer for who asked, the account, the commands it ran and the yes that allowed them.

A model is always named with its provider, because several providers can have the same one. Each answer keeps the account it ran on. When an account reached its limit and another one went on, each has its own part. Older answers, and the small part that nobody could tell, are under "account not recorded". A small amount that was written down without a model, such as for a tool's own question, is under "Not known".

Work that still runs is added when it ends. The status bar counts it at once, so its number for today can be higher.

## Plans and this computer

**Plans** has each of your accounts with how much of it is used and when it starts over, as the provider reports it. **Tokens by account** is for the time you chose. Click an account to see only its work.

**This computer** says what it is made of and what it is doing. What the system does not tell is left out. On a wide window it stands at the left, and else under the plans. Press **CPU**, **RAM** or **Disk** over the list of programs to put the ones that use the most of it first. Disk is what a program reads and writes each second. A dash means that Workstation may not know, as with programs of the system.

If you use a paid key, its dollars are with the plans. They come from the list prices of the providers, and a model without a known price counts as nothing.

## Set a limit

In **Preferences, Models & providers**:

| Limit | What it holds |
| --- | --- |
| Paid keys, per day | Dollars in one day |
| Paid keys, per month | Dollars in one calendar month |
| Subscriptions, without you | The share of a subscription that work without you may use |

All of them are off until you set them. No agent can change them. The dollars count what is paid for by use, and the share counts for a subscription, also a Claude plan.

## At the limit

Work waits. Nothing fails and nothing is lost. It goes on when the limit starts over, when you raise it, or when you let it. The Inbox tells you.

Your own message goes through after one question. For dollars, a yes is worth the same limit once more, so there is always a next stop. For a subscription it lasts until the plan starts over.

A request that is already on its way still ends, so spending can go a little over.

## Several accounts

If you have more than one account of your own at a provider, add them in Models & providers. Claude accounts sign in through Claude Code itself.

The model menu at the message box then has **Account** under the models. It opens into the accounts of the provider in use, with how much of each plan is used. Your choice is for that conversation, like its model, so two conversations can work on two accounts at once. In a new conversation it is the account that new work starts with.

**Plans** in the status bar shows how much is used of every provider's plan, by the account that is nearest to full. Point at it for all accounts: the five hours, the week, and when the week starts over.

When 90% of a Claude plan's five hours or week is used, Workstation goes on with the Claude account that has the most room, from the next message, and tells you. A conversation where you chose an account stays on it. **Switch account at** makes that 95%, or leaves it to you.

## Use less

- Give simple agents a smaller model, in their [agent file](../build/agents.md).
- Choose a small background model.
- With [rtk](https://github.com/rtk-ai/rtk) installed, long command output is shortened before a model reads it.

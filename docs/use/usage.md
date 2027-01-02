---
title: Usage and spending limits
description: See what your agents use, and set a point at which work waits for you.
order: 7
---

## What was used

**Usage** shows tokens and cost by day, by project and by model. On Claude Code it shows how much of the plan is used, as Claude Code reports it.

Costs come from the list prices of the providers. A model without a known price counts as nothing.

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

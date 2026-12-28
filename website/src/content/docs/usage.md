---
title: Usage and spending limits
description: See what your agents use, and set a point at which work waits for you.
group: Use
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

All of them are off until you set them. No agent can change them.

## At the limit

Work waits. Nothing fails and nothing is lost. It goes on when the limit starts over, when you raise it, or when you let it. The Inbox tells you.

Your own message goes through after one question. A yes is worth the same limit once more, so there is always a next stop.

A request that is already on its way still ends, so spending can go a little over.

## Several Claude accounts

If you have more than one Claude account of your own, you can add them in Models & providers and choose which one answers in the status bar. Each signs in through Claude Code itself.

## Use less

- Give simple agents a smaller model, in their [agent file](/docs/agents/).
- Choose a small background model.
- With [rtk](https://github.com/rtk-ai/rtk) installed, long command output is shortened before a model reads it.

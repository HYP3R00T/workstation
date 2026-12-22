# Provider usage meters and auto-switch

Status: built for model providers in `apps/core/src/usage/subscriptions.ts` (2026-12-22), where it differs from the draft below:

- It covers the subscriptions signed in to in Workstation, not the coding agents' own command-line tools, and never asks another tool. The share used and its reset come from the provider's own answers: Claude's headers (checked against a real answer) and ChatGPT's through the `openai-codex` sign-in (not yet checked against a real one). The `openai` sign-in reports no share, so only Workstation's own token count shows for it.
- Switching is always on, as Rajesh decided; the share it starts at is the setting `usage.switchAt` (Preferences, Models & providers; 90% unless changed, any whole percent). A reached limit moves the same request to the closest model by price in the model picker, on another signed-in subscription, until the reset; from that share, only conversations not already running on that subscription move. The conversation's chosen model does not change and a paid API key is never used.
- The Usage page shows every subscription, the status bar those at that share or more, and Athena's State the same.

The rest is the draft it came from.

Idea: show how much plan allowance is left for each attached provider (not the context window), and let Core move to another provider when a long conversation is nearly out.

## What exists today

> The delegation code this section describes was removed on 2026-12-22 with the outside coding agents.

- Delegation already skips agents that are out of tokens. `apps/core/src/builtins/delegate/order.ts` keeps an in-memory map of exhausted agents for one hour.
- The signal is a regex over a failed run's text (`outOfTokens`): usage limit, rate limit, quota, credits, not signed in. So we learn only after a failure, and the state is lost on restart.
- Each adapter reads per-run token counts (input and output) from the CLI. Claude Code also reports cost. Nothing reads the remaining allowance.
- The order is shown on the delegation page with the exhausted state. There are no meters.

## What each provider exposes

| Provider                             | Remaining allowance                                               | How to read it                                                                                                                                             | Reliability                                                                                 |
| ------------------------------------ | ----------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------- |
| Claude Code (subscription)           | Percent used and reset time for the 5-hour and 7-day windows      | Statusline JSON (`rate_limits.five_hour`, `seven_day`) and `/usage`. Pro or Max only, windows can be absent, and field availability varied across versions | Good when present, needs a version check                                                    |
| Codex (ChatGPT plan)                 | Percent left and reset for the 5-hour and weekly windows          | `/status` in a session; third-party tools call the ChatGPT backend usage endpoint                                                                          | Unofficial endpoint, can disagree with the real limit, not available on some Edu workspaces |
| Antigravity (`agy`)                  | Per model group, limit left and reset, 5-hour and weekly          | `agy usage --json` (v1.5.22 and later), not with a Gemini API key                                                                                          | Official command, but users report stale or wrong numbers                                   |
| API keys (Anthropic, OpenAI, others) | Requests and tokens left in the current minute window, with reset | Response headers on every call (`anthropic-ratelimit-tokens-remaining`, `x-ratelimit-remaining-tokens`)                                                    | Reliable but only a short rate window. No balance or spend cap is exposed this way          |

Takeaways:

- Subscription meters come from the vendor CLI itself, so reading them through the CLI is the legal, supported path. Calling private backend endpoints with the stored login token is a grey area and should be avoided.
- API keys have no "plan left", only a rate window. For those we show our own spend (tokens and list-price cost from the usage we already record) and treat a 429 as the signal.
- Every number is a hint. All three subscription sources have reports of being wrong, so a real out-of-tokens failure always wins.

## Proposed design

Collect

- One small `usage` module in Core with a reader per provider, each returning the same shape: a list of windows (`label`, `percentLeft`, `resetsAt`) plus `checkedAt`.
- Readers run on demand: when the page opens, when a run ends, and when a run fails. No constant polling, matching the owner's earlier wish.
- The existing failure regex stays as the fallback and also writes to the same store.

Store

- A single JSON file in Core's data folder (`provider-usage.json`), latest reading per provider plus a short history of run token counts for "what got used and how". This also fixes the lost-on-restart exhausted state.

Show

- Per provider, a small meter per window (5-hour, weekly) as icon plus thin bar, with the reset time on hover. No words unless there is no common icon.
- Placed on the delegation order page and as a compact strip in the provider picker. A stale reading shows dimmed with its age.

Auto-switch

- Off by default, opt-in per conversation.
- Only at a turn boundary or a new delegation, never mid-turn.
- Trigger: the active provider's tightest window is under a threshold (suggest 10 percent left) or it just failed with out of tokens.
- Target: the next enabled subscription provider in the delegation order that has room. Never an API key that bills money unless the user has allowed that provider for switching.
- Never silent: the conversation gets a visible note ("Switched from Codex to Claude Code, 5-hour window at 6 percent"), and the user can undo it.
- If nothing has room, stop and tell the user, with the earliest reset time.

## Open questions

1. How should the first version tell us the numbers: meters only, or meters plus auto-switch?
2. Does the history of per-run tokens belong in the first version, or only the latest reading?

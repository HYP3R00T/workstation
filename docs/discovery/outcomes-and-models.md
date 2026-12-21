# Outcomes and models

How Workstation learns which model does which kind of work well enough, built on 2026-12-21. Three parts: the outcome ledger records what happened, the grade checks a worker's report against what it did, and the model ladder picks a worker's model from the ledger.

## The outcome ledger

Each work row (`state.work`, `apps/core/src/conversation/work.ts`) carries:

| Field                         | What it holds                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                        | build, bug, research or other. Given by `admin_work` or the delegation, otherwise guessed from the title's words (`workKind`).  |
| `model`, `thinking`, `tokens` | Taken when the row ends from the conversation that did it: its model, thinking level and the tokens its usage document counted. |
| `outcome`                     | good, ok, redo or failed. Set when the row ends: done is good and failed is failed, unless the grade or the coordinator set it. |

The same task recorded again for the same project within 24 hours (titles sharing most of their words) marks the earlier finished row as redo: a task that comes back did not hold. A row with no conversation of its own counts under its owner.

`outcomeRollup` groups the last seven days of finished rows by kind and model. One line of it goes into the coordinator's briefing (a Lead sees only its project), and the Usage page shows it as a bar per kind and model.

## The grade

When a worker (a background agent) ends its turn, Core grades its report before the parent sees it (`apps/core/src/conversation/grade.ts`). No model call: Core reads the worker's tool calls and their output and checks each claim the report makes.

| Claim in the report             | Evidence needed in the tool output           |
| ------------------------------- | -------------------------------------------- |
| committed                       | a `git commit` that succeeded                |
| pushed                          | a `git push` that was not rejected           |
| tests pass                      | a test command whose output shows no failure |
| typecheck, lint or build passes | such a check whose output shows no failure   |

A report with a claim and no evidence fails. Core sends the worker back once with the failures named; its second answer is final. Files changed with no check run is not a failure, only a lesser outcome.

| Result                                         | Outcome                                                                   |
| ---------------------------------------------- | ------------------------------------------------------------------------- |
| Passed first time, checks ran                  | good                                                                      |
| Passed first time, files changed with no check | ok                                                                        |
| Passed after the retry                         | ok                                                                        |
| Failed after the retry                         | failed, and the parent's report ends with Core's note naming the failures |

The retry lives in the reporter task (`apps/core/src/tools/background-agents.ts`): its report phase sleeps on the retried submission instead of reporting. Core reads the child's entries through the harness, not its Channel, since opening a Channel inside the task waits. Tests: `grade.test.ts`.

Limits: the check is by pattern, so a claim worded unusually passes unseen, and the evidence is the worker's whole history, so an earlier delegation's commit counts. Workers reported by coding agents outside Workstation (`delegate`) are not graded.

## The model ladder

Off by default: Preferences, Models & providers, Workers, "Cheapest model that holds" (`models.ladder`). The rungs are the models in the owner's picker, cheapest first by list price per million tokens (`apps/core/src/conversation/ladder.ts`).

- **Start.** When a coordinator starts a worker, Core guesses the work's kind from the task and starts the worker on the cheapest rung below the coordinator's model that holds for that kind: at least 3 finished rows of the kind on that model in the last 30 days, 80% of them good or ok. Without that evidence it keeps the coordinator's model, so the ladder never goes down on a guess.
- **Climb.** When the grade fails and Core sends the worker back, the worker moves one rung up first, so the retry runs on a dearer model. Its row records the model that finished.
- **Not built: switching provider near its limit.** Moving workers to another signed-in provider when one is near its plan limit, keeping a reserve for the coordinator, needs each plan's remaining allowance, which Core does not read yet ([Provider usage meters and auto-switch](provider-usage-and-auto-switch.md)). The page shows it as Coming soon.

Limits: list price stands in for cost, so subscription models rank by what they would cost on an API key. Only a coordinator's workers use the ladder; a conversation the owner starts keeps the model they picked. Tests: `ladder.test.ts`.

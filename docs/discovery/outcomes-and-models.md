# Outcomes and models

How Workstation learns which model does which kind of work well enough, built on 2026-12-21. Two parts: the outcome ledger records what happened, and the grade checks a worker's report against what it did.

## The outcome ledger

Each work row (`state.work`, `apps/core/src/conversation/work.ts`) carries:

| Field                         | What it holds                                                                                                                   |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `kind`                        | build, bug, research or other. Given by `admin_work` or the delegation, otherwise guessed from the title's words (`workKind`).  |
| `model`, `thinking`, `tokens` | Taken when the row ends from the conversation that did it: its model, thinking level and the tokens its usage document counted. |
| `outcome`                     | good, ok, redo or failed. Set when the row ends: done is good and failed is failed, unless the grade or the coordinator set it. |

A later task, even with the same title, does not change an earlier row’s outcome. A follow-up to completed work gets its own row. A row with no conversation of its own counts under its owner. Existing historical outcomes are not rewritten.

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

## The model ladder (removed)

A switch, off by default and never used, that started workers on the cheapest model the ledger showed holding their kind of work. Removed on 2026-12-22 with the routing model; workers use their coordinator's model. The last version with the code is `d421227`.

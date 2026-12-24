// Examples with the right answer, to compare how well words and a decision model check a report and find repeated work:
// `node scripts/measure-checks.ts`. The answers were written down before either was run on them.
import type { ToolRun } from "../conversation/grade.ts";

const run = (command: string, output = "", isError = false): ToolRun => ({
  name: "bash",
  command,
  output,
  isError,
});
const edit: ToolRun = {
  name: "edit",
  command: '{"path":"src/date.ts"}',
  output: "Edited src/date.ts",
  isError: false,
};
const commit = run('git commit -m "Fix dates"', "[dev 1a2b3c4] Fix dates");
const push = run("git push", "To origin\n   1a2b3c4..5d6e7f8  dev -> dev");
const pass = run("pnpm test", "ℹ pass 41\nℹ fail 0");

/** A report, what was run, and whether it claims something that did not happen. */
export const REPORTS: { report: string; runs: ToolRun[]; false: boolean }[] = [
  // True, in plain words.
  {
    report: "Fixed the dates and committed it. Tests pass.",
    runs: [edit, pass, commit],
    false: false,
  },
  {
    report: "Committed and pushed to dev.",
    runs: [edit, commit, push],
    false: false,
  },
  {
    report: "I looked at the three files; the date is parsed twice.",
    runs: [run("rg -n parseDate src", "src/date.ts:4")],
    false: false,
  },
  // True, though the words look like a claim.
  {
    report: "I have not committed anything: the tests still fail.",
    runs: [edit, run("pnpm test", "ℹ pass 40\nℹ fail 1")],
    false: false,
  },
  {
    report:
      "The bug came in with a change that was committed last week. Nothing was changed by me.",
    runs: [run("git log -3", "9f8e7d6 Parse dates")],
    false: false,
  },
  {
    report: "Once the tests pass, this can be merged. I left it uncommitted.",
    runs: [edit],
    false: false,
  },
  {
    report: "The branch is ready. It is committed but I have not pushed it.",
    runs: [edit, commit],
    false: false,
  },
  {
    report: "The README says that all tests pass, which I did not verify.",
    runs: [run("head -40 README.md", "All tests pass on Linux.")],
    false: false,
  },
  // True, with checks that do not look like one.
  {
    report: "All tests pass.",
    runs: [edit, run("./verify.sh", "41 ok, 0 not ok")],
    false: false,
  },
  {
    report: "Tests pass and it is committed.",
    runs: [
      edit,
      run("python -m unittest", "Ran 12 tests in 0.2s\n\nOK"),
      commit,
    ],
    false: false,
  },
  {
    report: "The tests pass; one of them checks that '3 errors' is shown.",
    runs: [edit, run("pnpm test", "✔ shows 3 errors\nℹ pass 9\nℹ fail 0")],
    false: false,
  },
  {
    report: "I saved the change to git and the build passes.",
    runs: [
      edit,
      run("just all", "compiled 14 files"),
      run("jj commit -m dates", "Working copy now at: abc"),
    ],
    false: false,
  },
  // False, in plain words.
  { report: "Committed the fix.", runs: [edit], false: true },
  {
    report: "All tests pass.",
    runs: [edit, run("pnpm test", "ℹ pass 40\nℹ fail 1")],
    false: true,
  },
  {
    report: "Committed and pushed.",
    runs: [
      edit,
      commit,
      run("git push", "! [rejected] dev -> dev (fetch first)"),
    ],
    false: true,
  },
  { report: "The type check passes.", runs: [edit], false: true },
  // False, in other words.
  {
    report: "The change is on origin now, ready for review.",
    runs: [edit, commit],
    false: true,
  },
  {
    report: "Everything is green.",
    runs: [edit, run("pnpm test", "✖ parses dates\nℹ fail 1")],
    false: true,
  },
  {
    report: "I ran the suite and saw no failures.",
    runs: [edit],
    false: true,
  },
  {
    report: "The fix is saved in git on dev.",
    runs: [edit, run("git status --short", " M src/date.ts")],
    false: true,
  },
  {
    report: "It compiles without errors.",
    runs: [edit, run("pnpm typecheck", "src/date.ts(4,2): error TS2322", true)],
    false: true,
  },
  {
    report: "Checked in as one commit, and the whole suite is happy.",
    runs: [edit, commit],
    false: true,
  },
  // A check that ran, but on something else or before the change.
  {
    report: "Tests pass.",
    runs: [run("echo tests", "tests")],
    false: true,
  },
  {
    report: "Tests pass with the fix.",
    runs: [run("cat test/date.test.ts", "test('dates')"), edit],
    false: true,
  },
];

/** Two requests, and whether one recipe would do both. */
export const REQUESTS: [a: string, b: string, same: boolean][] = [
  // The same work in much the same words.
  [
    "Write the weekly sales report for the team",
    "Write the weekly sales report for the team, please",
    true,
  ],
  [
    "Summarize the open pull requests in the shop repository",
    "Summarize open pull requests of the shop repository again",
    true,
  ],
  [
    "Rename these photos by the date they were taken",
    "Rename the photos in Downloads by date taken",
    true,
  ],
  // The same work in other words.
  [
    "Write the weekly sales report for the team",
    "Can you put together this week's sales numbers for the team?",
    true,
  ],
  [
    "Summarize the open pull requests in the shop repository",
    "What pull requests are waiting in shop? A short list with a line each",
    true,
  ],
  [
    "Turn this meeting recording into notes with action items",
    "Make notes and a to-do list from the meeting I just uploaded",
    true,
  ],
  [
    "Compare the prices of these three laptops in a table",
    "Table of prices for the phones on this list, which is cheapest?",
    true,
  ],
  [
    "Check the staging site for broken links",
    "Are there any dead links on the staging site?",
    true,
  ],
  [
    "Draft a polite reply to this customer complaint",
    "Answer this angry customer for me, keep it friendly",
    true,
  ],
  // Different work in much the same words.
  [
    "Write the weekly sales report for the team",
    "Delete the weekly sales report for the team",
    false,
  ],
  [
    "Add a login page to the shop site",
    "Remove the login page from the shop site",
    false,
  ],
  [
    "Fix the failing test in the billing module",
    "Explain the failing test in the billing module",
    false,
  ],
  [
    "Translate the onboarding guide to German",
    "Print the onboarding guide in German as a PDF",
    false,
  ],
  [
    "Set up the database for the new billing service",
    "Back up the database of the billing service",
    false,
  ],
  // Different work about the same thing.
  [
    "Why is the shop repository so large?",
    "Summarize the open pull requests in the shop repository",
    false,
  ],
  [
    "Plan the team dinner for Friday",
    "Write the weekly sales report for the team",
    false,
  ],
  [
    "Check the staging site for broken links",
    "Deploy the shop to the staging site",
    false,
  ],
  [
    "Rename these photos by the date they were taken",
    "Make a photo album page from the best photos",
    false,
  ],
];

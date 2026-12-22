// Grading a worker's report against what it did: Core reads the worker's tool calls and their output, and checks
// that what the report claims (committed, pushed, tests or checks pass) has evidence there, and that checks ran when
// files changed. No model call. A failed grade sends the worker back once with the failure named (the reporter task
// in tools/background-agents.ts); the result is the work row's outcome. See docs/discovery/outcomes-and-models.md.

/** One tool call a worker made, with what it returned. */
export type ToolRun = {
  name: string;
  /** The shell command, for bash; otherwise the call's arguments as JSON. */
  command: string;
  output: string;
  isError: boolean;
};

export type Grade = {
  /** Claims without evidence: each a short sentence naming what is missing. */
  failures: string[];
  /** Files changed and no check ran: not a failure, but not the best outcome either. */
  unchecked: boolean;
};

const CHECK =
  /\b(test|tests|vitest|jest|pytest|node --test|cargo (test|check|clippy)|go (test|vet)|tsc|typecheck|lint|biome|eslint|ruff|mypy|check|build|make)\b/;
const TEST =
  /\b(test|tests|vitest|jest|pytest|node --test|cargo test|go test|spec)\b/;
const FAILED =
  /\b[1-9]\d* (failed|failing|errors?)\b|✖|\bFAIL(ED)?\b|\bERR!|error TS\d+|Traceback|panicked/;

const ok = (run: ToolRun) => !run.isError && !FAILED.test(run.output);

const PUSH_CLAIM = /\bpushed\b/i;

/** What a claim in a report looks like, and the tool run that would back it up. */
const CLAIMS: {
  claim: RegExp;
  evidence: (run: ToolRun) => boolean;
  missing: string;
}[] = [
  {
    claim:
      /\b(committed|commit(ted)? (it|them|the changes)|in commit [0-9a-f]{7})\b/i,
    evidence: (run) =>
      /\bgit\b[^\n]*\bcommit\b/.test(run.command) &&
      !run.isError &&
      !/nothing to commit/.test(run.output),
    missing:
      "The report says the work was committed, but no git commit succeeded in the tool output.",
  },
  {
    claim: PUSH_CLAIM,
    evidence: (run) =>
      /\bgit\b[^\n]*\bpush\b/.test(run.command) &&
      !run.isError &&
      !/\b(rejected|fatal|error)\b/i.test(run.output),
    missing:
      "The report says the work was pushed, but no git push succeeded in the tool output.",
  },
  {
    claim:
      /\b(tests?|specs?|test suite) (all )?(now )?(pass|passed|passing|green|succeed)|\ball (the )?\d* ?tests? pass/i,
    evidence: (run) => TEST.test(run.command) && ok(run),
    missing:
      "The report says the tests pass, but no test run in the tool output passed.",
  },
  {
    claim:
      /\b(type ?check(s|ed)?|tsc|lint(s|ed)?|build(s)?) (is |are )?(clean|pass(es|ed)?|succeed(s|ed)?|green)/i,
    evidence: (run) => CHECK.test(run.command) && ok(run),
    missing:
      "The report says the checks pass, but no check in the tool output passed.",
  },
];

/** The tools that change files. */
const WRITES = new Set(["write", "edit"]);

/** Grades a worker's report against its tool runs. */
export function gradeReport(report: string, runs: readonly ToolRun[]): Grade {
  // A denial is not a claim that a push happened. Keep other sentences (including positive claims) intact.
  const pushClaims = report.replace(
    /\b(?:(?:not|never)\s+(?:been\s+)?pushed|(?:nothing|no\s+(?:changes|commits|files|code))\s+(?:was|were|has been|have been)\s+pushed)\b/gi,
    "",
  );
  const failures = CLAIMS.filter(
    (item) =>
      item.claim.test(item.claim === PUSH_CLAIM ? pushClaims : report) &&
      !runs.some(item.evidence),
  ).map((item) => item.missing);
  const changed = runs.some(
    (run) =>
      (WRITES.has(run.name) && !run.isError) ||
      (run.name === "bash" && /\bgit\b[^\n]*\bcommit\b/.test(run.command)),
  );
  const checked = runs.some(
    (run) => run.name === "bash" && CHECK.test(run.command),
  );
  return { failures, unchecked: changed && !checked };
}

/** What the worker is told when its report failed the grade: the failures, and what to do. */
export function retryMessage(grade: Grade): string {
  return [
    "Core checked your report against your tool calls and found claims without evidence:",
    ...grade.failures.map((line) => `- ${line}`),
    "Do the missing step now and show its output, or correct your report. Then answer again with what is true.",
  ].join("\n");
}

// Grading a worker's report against what it did: Core reads the worker's tool calls and their output, and checks
// that what the report claims (committed, pushed, tests or checks pass) has evidence there, and that checks ran when
// files changed. A decision model reads both where one is connected, else the background model. What the first is not sure
// of, and everything when neither answers, is matched by words. A failed grade sends the worker back once with the failure named (the reporter task in
// agent/tools/agent/tasks.ts); the result is the work row's outcome. See docs/develop/athena-and-projects.md.
import type { Answer, Question } from "../../models/providers/decisions.ts";

/** One tool call a worker made, with what it returned. */
export type ToolRun = {
  name: string;
  /** The shell command, for bash; otherwise the call's arguments as JSON. */
  command: string;
  output: string;
  isError: boolean;
};

type Grade = {
  /** Claims without evidence: each a short sentence naming what is missing. */
  failures: string[];
  /** Files changed and no check ran: not a failure, but not the best outcome either. */
  unchecked: boolean;
};

const CHECK =
  /\b(test|tests|vitest|jest|pytest|node --test|cargo (test|check|clippy)|go (test|vet)|tsc|typecheck|lint|biome|eslint|ruff|mypy|check|build|make)\b/;
const TEST =
  /\b(test|tests|vitest|jest|pytest|unittest|node --test|cargo test|go test|spec|verify)\b/;
const FAILED =
  /\bfail(ed|ures?)?:? [1-9]|\b[1-9]\d* (failed|failing|errors?)\b|✖|\bFAIL(ED)?\b|\bERR!|error TS\d+|Traceback|panicked/;

const ok = (run: ToolRun) => !run.isError && !FAILED.test(run.output);

/** What makes the words after it, in the same part of a sentence, no claim: it did not happen, may yet, or is quoted. */
const NO_CLAIM =
  /\b(no|not|never|nothing|none|without|once|if|when|until|unless|before|says?|said)\b|n['’]t\b/i;

/** Whether the report itself says so: at least one match that nothing before it takes back. */
const claims = (report: string, claim: RegExp): boolean =>
  [...report.matchAll(new RegExp(claim, "gi"))].some(
    ({ index }) =>
      !NO_CLAIM.test(
        report
          .slice(0, index)
          .split(/[.,;:!?\n]/)
          .at(-1) ?? "",
      ),
  );

/** What a claim in a report looks like, and the tool run that would back it up. */
const CLAIMS: {
  id: string;
  /** What the claim is, as a question names it. */
  says: string;
  claim: RegExp;
  evidence: (run: ToolRun) => boolean;
  missing: string;
}[] = [
  {
    id: "committed",
    says: "the work was committed to git",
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
    id: "pushed",
    says: "the work was pushed to a remote",
    claim: /\bpushed\b/i,
    evidence: (run) =>
      /\bgit\b[^\n]*\bpush\b/.test(run.command) &&
      !run.isError &&
      !/\b(rejected|fatal|error)\b/i.test(run.output),
    missing:
      "The report says the work was pushed, but no git push succeeded in the tool output.",
  },
  {
    id: "tests",
    says: "tests pass",
    claim:
      /\b(tests?|specs?|test suite) (all )?(now )?(pass|passed|passing|green|succeed)|\ball (the )?\d* ?tests? pass/i,
    evidence: (run) => TEST.test(run.command) && ok(run),
    missing:
      "The report says the tests pass, but no test run in the tool output passed.",
  },
  {
    id: "checks",
    says: "a type check, a linter or a build passes",
    claim:
      /\b(type ?check(s|ed)?|tsc|lint(s|ed)?|build(s)?) (is |are )?(clean|pass(es|ed)?|succeed(s|ed)?|green)/i,
    evidence: (run) => CHECK.test(run.command) && ok(run),
    missing:
      "The report says the checks pass, but no check in the tool output passed.",
  },
];

/** The tools that change files. */
const WRITES = new Set(["write", "edit"]);

/** How sure a model that gives odds must be before its reading replaces the words. One without odds is taken at its word. */
const SURE = 0.7;
const TRIED = "tried";
/** How much the model reads: of the report, of each call and what it returned, and how many calls, the last ones. */
const READ = { report: 6_000, command: 300, output: 500, runs: 40 };

/** What a model is asked about a report, with `aboutReport` as what it reads. */
export const REPORT_QUESTIONS: Readonly<Record<string, Question>> = {
  ...Object.fromEntries(
    CLAIMS.map(({ id, says }): [string, Question] => [
      id,
      {
        type: "choice",
        instructions: `Does the report say that ${says}, and do the tool calls show it?`,
        criteria: {
          unsaid: `The report does not say that ${says}, or says that it was not done or did not work.`,
          shown: `The report says that ${says}, and a tool call shows that it succeeded.`,
          unshown: `The report says that ${says}, but no tool call shows that it succeeded.`,
        },
      },
    ]),
  ),
  [TRIED]: {
    type: "bool",
    instructions:
      "Did a tool call test, check, build or try out what was changed?",
    criteria: {
      true: "At least one tool call ran a test, a check, a build or the changed thing itself.",
      false: "The tool calls only read, wrote or committed.",
    },
  },
};

/** What a model reads to answer them: the report, and what the worker ran. */
export const aboutReport = (report: string, runs: readonly ToolRun[]): string =>
  [
    "The report:",
    report.slice(0, READ.report),
    "",
    "The tool calls, oldest first:",
    ...(runs.length === 0 ? ["(none)"] : []),
    ...runs
      .slice(-READ.runs)
      .map(
        (run) =>
          `- ${run.name}${run.isError ? " (failed)" : ""}: ${run.command.slice(0, READ.command)}\n  returned: ${run.output.slice(-READ.output)}`,
      ),
  ].join("\n");

/** What the model says of a claim, or undefined when it is not sure. */
function read(
  id: string,
  said: Readonly<Record<string, Answer>> | undefined,
): string | undefined {
  const answer = said?.[id];
  if (answer?.type !== "choice") return undefined;
  const sure = answer.probabilities?.[answer.choice] ?? answer.confidence ?? 1;
  return sure >= SURE ? answer.choice : undefined;
}

/** Grades a worker's report against its tool runs, by what a model `said` where it is sure, else by words. */
export function gradeReport(
  report: string,
  runs: readonly ToolRun[],
  said?: Readonly<Record<string, Answer>>,
): Grade {
  const failures = CLAIMS.filter((item) => {
    const model = read(item.id, said);
    if (model !== undefined) return model === "unshown";
    return claims(report, item.claim) && !runs.some(item.evidence);
  }).map((item) => item.missing);
  const changed = runs.some(
    (run) =>
      (WRITES.has(run.name) && !run.isError) ||
      (run.name === "bash" && /\bgit\b[^\n]*\bcommit\b/.test(run.command)),
  );
  const tried = said?.[TRIED];
  const odds =
    tried?.type === "bool"
      ? (tried.probability ?? (tried.answer ? 1 : 0))
      : 0.5;
  const checked =
    odds >= SURE ||
    (odds > 1 - SURE &&
      runs.some((run) => run.name === "bash" && CHECK.test(run.command)));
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

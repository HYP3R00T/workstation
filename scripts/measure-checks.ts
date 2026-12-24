// How often words, and a decision model, are right about a worker's report and about repeated work, on the examples in
// apps/core/src/testing/judged-examples.ts. Words cost nothing. A model is asked only when one is named, about forty
// small calls, with the key in that provider's usual environment variable:
//   node scripts/measure-checks.ts
//   OPENROUTER_API_KEY=… node scripts/measure-checks.ts openrouter/<decision model>
import {
  aboutReport,
  gradeReport,
  REPORT_QUESTIONS,
} from "../apps/core/src/conversation/grade.ts";
import {
  requestsIn,
  requestsToJudge,
} from "../apps/core/src/conversation/learning.ts";
import { builtinModels } from "../apps/core/src/engine/ai-providers.ts";
import {
  type Asked,
  chooseDecider,
  decide,
} from "../apps/core/src/providers/decisions.ts";
import { ExtraModelChoice } from "../apps/core/src/providers/extra-models.ts";
import { REPORTS, REQUESTS } from "../apps/core/src/testing/judged-examples.ts";

const [wanted] = process.argv.slice(2);

/** Each request comes up often enough to count when both are the same. */
const said = (a: string, b: string) =>
  [a, b, b].map((text, at) => ({ text, at, conversation: at }));

function show(title: string, right: readonly boolean[], names: string[]) {
  console.log(`${title}: ${right.filter(Boolean).length} of ${right.length}`);
  for (const [at, ok] of right.entries())
    if (!ok) console.log(`  wrong: ${names[at]}`);
}
const reports = REPORTS.map(({ report }) => report);
const requests = REQUESTS.map(([a, b]) => `${a} | ${b}`);

show(
  "Reports, by words",
  REPORTS.map(
    (item) =>
      gradeReport(item.report, item.runs).failures.length > 0 === item.false,
  ),
  reports,
);
show(
  "Repeated work, by words",
  REQUESTS.map(([a, b, same]) => requestsIn(said(a, b)).length > 0 === same),
  requests,
);
show(
  "Repeated work, what a model would be asked about",
  REQUESTS.map(
    ([a, b, same]) => !same || requestsToJudge(said(a, b)) !== undefined,
  ),
  requests,
);

if (wanted !== undefined) {
  const models = builtinModels({});
  const extras = new ExtraModelChoice(models, () => "");
  await extras.refresh();
  const decider = chooseDecider(extras, () => ({ missing: "" }), wanted);
  if ("missing" in decider) throw new Error(decider.missing);
  const ask = async (asked: Asked) => {
    const answer = await decide(models, decider, asked);
    if ("error" in answer) throw new Error(answer.error);
    return answer.answers;
  };
  const graded: boolean[] = [];
  for (const { report, runs, false: wrong } of REPORTS) {
    const answers = await ask({
      about: aboutReport(report, runs),
      questions: REPORT_QUESTIONS,
    });
    graded.push(
      gradeReport(report, runs, answers).failures.length > 0 === wrong,
    );
  }
  show(`Reports, with ${wanted}`, graded, reports);
  const found: boolean[] = [];
  for (const [a, b, same] of REQUESTS) {
    const judged = requestsToJudge(said(a, b));
    const repeated =
      judged !== undefined && judged.answered(await ask(judged)).length > 0;
    found.push(repeated === same);
  }
  show(`Repeated work, with ${wanted}`, found, requests);
}

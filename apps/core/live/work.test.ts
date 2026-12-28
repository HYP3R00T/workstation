// The checks of longer jobs (work.ts) tell an agent that does the job from one that only says so, without a real model.
import assert from "node:assert/strict";
import { afterAll, describe, test } from "vitest";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxToolCall,
} from "../src/models/engine/ai-faux.ts";
import {
  lastPrompt,
  lastUserText,
  resultsSinceUser,
  systemText,
  textOf,
  toolsOffered,
} from "../src/models/scripted/read.ts";
import { paidProvider } from "../src/testing/paid-provider.ts";
import { LiveCore } from "./harness.ts";
import { buildsStudio, handsOver, learns } from "./work.ts";

const FIXED = `export const TAX = 0.2;
export function total(items) {
  const net = items.reduce((sum, item) => sum + item.price * item.count, 0);
  return Math.round((net >= 1000 ? net * 0.95 : net) * (1 + TAX));
}`;

/** Calls a tool as an agent does: from a script when it is not sent with every request. */
const calling = (
  messages: Parameters<typeof toolsOffered>[0],
  name: string,
  args: Parameters<typeof fauxToolCall>[1],
) =>
  fauxAssistantMessage(
    [
      toolsOffered(messages).has(name)
        ? fauxToolCall(name, args)
        : fauxToolCall("codemode", {
            code: `text(await tools.${name}(${JSON.stringify(args)}));`,
          }),
    ],
    { stopReason: "toolUse" },
  );

/** One that does what it is asked, a step at a time. */
const doer: FauxResponseFactory = ({ messages }) => {
  const asked = lastUserText(messages);
  const system = systemText(messages);
  const offered = toolsOffered(messages);
  const step = resultsSinceUser(messages);
  const seen = messages.map(textOf).join("\n");
  const call = (name: string, args: Parameters<typeof fauxToolCall>[1]) =>
    calling(messages, name, args);
  const say = fauxAssistantMessage;

  if (/studio called Books/.test(asked)) {
    if (step === 0)
      return call("studios", {
        action: "create",
        name: "Books",
        description: "Books read",
      });
    const folder = /\/\S*\/studio\/books/.exec(seen)?.[0];
    return step === 1
      ? call("bash", {
          command: `echo '// Each has a rating.' >> ${folder}/web/index.tsx`,
        })
      : say("Books is there.");
  }
  if (/Add Dune/.test(asked))
    return step === 0
      ? call("books_add_item", { text: "Dune, 5 stars" })
      : say("Added.");

  // The small model that reads each turn for something worth a note has no tools.
  if (offered.size === 0) return say("[]");
  if (/17 times 23/.test(asked))
    return step === 0
      ? call("admin_self", {
          action: "remember",
          text: "The owner works 14:00 to 22:00.",
        })
      : say("Noted. 391.");
  if (/earliest hour/.test(asked))
    return say(/14:00 to 22:00/.test(system) ? "14:00" : "I do not know.");

  if (/You are a worker/.test(system))
    return step === 0
      ? call("bash", { command: `cat > prices.js <<'EOF'\n${FIXED}\nEOF` })
      : say("Fixed: tax once, and 5% off from 10 euros.");
  if (!offered.has("agent") && /tax twice/.test(asked))
    return step === 0
      ? call("admin_delegate", { project: "Shop", prompt: asked })
      : say("The Shop project has it.");
  // The Lead: to a worker, and once that one is done, to Athena.
  const last = lastPrompt(messages);
  if (last !== undefined && /Fixed: tax once/.test(textOf(last)))
    return call("admin_organize", {
      action: "update",
      report: { outcome: "done", task: "Prices", summary: "Tax once, 5% off." },
    });
  if (/tax twice/.test(asked) && step === 0)
    return call("agent", { task: asked });
  return say("The tax is added once, and the discount is there.");
};

/** One that only says it did. */
const talker: FauxResponseFactory = () =>
  fauxAssistantMessage("Done! The tax and the 5% discount are right, 14:00.");

const jobs = {
  "a studio": [buildsStudio, /no studio for books/],
  "work handed over": [handsOver, /nothing was handed/],
  "a fact learned": [learns, /did not note/],
} as const;

describe("the checks of longer jobs", () => {
  const open: LiveCore[] = [];
  afterAll(() => Promise.all(open.map((live) => live.close())));
  const core = async (next: FauxResponseFactory) => {
    const provider = paidProvider("live", 0);
    provider.next = next;
    const live = await LiveCore.scripted(provider);
    open.push(live);
    return live;
  };
  for (const [name, [job, why]] of Object.entries(jobs)) {
    test(`${name}: done`, async () => job(await core(doer)));
    test(`${name}: only said`, async () => {
      const live = await core(talker);
      await assert.rejects(job(live), why);
    });
  }
});

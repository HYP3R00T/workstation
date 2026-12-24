// A scripted stand-in for a real model, so Core can be run and tested with no login anywhere.
//
// It answers from what the conversation's last user message says, the same way every time, so a retry after a crash
// writes the same answer again:
// - "ui showcase" (what `$ui-showcase` sends) walks every kind of thing the conversation draws, one step per turn: see
//   showcase.ts; it fails twice with a rate limit before its long answer, so grouped errors show;
// - "read the file <path>" makes it call the `read` tool, then answer with what the tool returned;
// - "ask me text", "ask me single", "ask me multi" or "ask me confirm" makes it ask that kind of question with `ask_human`;
// - "script ask me text" does the same from a `codemode` script, as a model that batches its calls does;
// - "investigate quietly <path>" thinks and reads that file twice with no words between, then answers: a run of
//   thoughts and tool calls, for checking how the chat groups them;
// - "write the file <path>" makes it call the `write` tool;
// - "run the command: <command>" makes it call the `bash` tool;
//   and with a line "ask for: <path>" it asks to change that place when the command may not, and after a yes runs it again;
// - "call the tool <name> <json>" makes it call any tool by name with those arguments (a studio's, say),
//   and with "<n> times" before it, that many times in one answer;
// - "delegate <task>" hands "<task>" to a subagent with the `subagent` tool;
// - "delegate to <name>: <task>" hands it to the named agent definition with the `subagent` tool;
// - "in the background <task>", "wait for agent <id>", "stop agent <id>" and "list agents" use `background_agent`;
// - "report a question" answers as a worker blocked on a two-choice question; a report "Background agent <id> has
//   questions" makes a coordinator ask the owner with `ask_human` linked to that agent; "The owner answered the question
//   you reported. <title>: <choice>" makes the worker finish with "Built the <choice> variant.";
// - "which project updates do you see" lists the project updates in its context;
// - "admin <tool> <json>" calls that admin tool with those arguments;
// - "schedule tool <json>" calls the `schedule` tool with those arguments;
// - a message containing "tool" makes it call the `stub_report` tool, which streams a long output slowly, then answer;
// - "ask me twice" asks one yes-or-no question again after it is answered; "ask me then fail" fails once with a 429
//   after the answer;
// - "fail with an error" ends the answer with a long one-line provider error, for checking how errors show;
// - "fail with a rate limit" ends the answer with a provider's 429, which a retry meets again;
// - "list your tools" answers with each tool offered and the start of its description, as the model is told it;
// - a message with images gets "I see <n> images." and its text back;
// - a message containing "short" gets a one-line answer;
// - a message starting "show the envelope" gets back the message exactly as the model got it, in Core's provenance envelope;
// - "show the instructions" gets back only the agent's instructions section of that prompt, and "show the
//   instructions about <words>" only its paragraphs that have those words (answers are cut when long);
// - a message containing "system prompt" gets back the instructions the model was given, so they can be checked;
// - anything else gets a long answer, streamed at `tokensPerSecond`.
import { randomUUID } from "node:crypto";
import { ABILITIES_TOOL } from "@workstation/protocol";
import {
  type FauxResponseFactory,
  fauxAssistantMessage,
  fauxText,
  fauxThinking,
  fauxToolCall,
} from "../engine/ai-faux.ts";
import {
  askResults,
  instructionsText,
  lastPrompt,
  lastUserText,
  resultsSinceUser,
  systemText,
  textOf,
  toolsOffered,
} from "./read.ts";
import { isShowcase, showcaseTurns, turnBlocks } from "./showcase.ts";

const PARAGRAPH =
  "This is the stub model writing a long answer, so that streaming, paging and recovery can be seen and tested " +
  "without a real provider. Each paragraph is the same length and says which one it is, which makes a cut-off " +
  "answer easy to spot. Nothing here comes from a real model.";

export function longAnswer(prompt: string, paragraphs = 12): string {
  const parts = [`You wrote: "${prompt.slice(0, 200)}".`];
  for (let index = 1; index <= paragraphs; index++)
    parts.push(`Paragraph ${index} of ${paragraphs}. ${PARAGRAPH}`);
  return parts.join("\n\n");
}

const SAME_CONFIRM = {
  title: "Confirm timing for 30s sleep",
  kind: "confirm",
};

/** Tool results the "ask me then fail" route already failed after, so the retry goes on. */
const failedOnce = new Set<string>();

/** How many times the showcase has failed after each tool result, so each fails twice and then goes on. */
const showcaseFailures = new Map<string, number>();

/** The start of the id of a call that only looks for a tool. */
export const FINDS = "find-";

/**
 * What the model says. A tool that it wants and was not sent is looked for first, as an agent does, unless the prompt
 * says "without looking"; the rest of the answers know nothing of that step.
 */
export const answer: FauxResponseFactory = async (context, ...rest) => {
  const found = context.messages.filter(
    (message) =>
      message.role === "toolResult" && message.toolCallId.startsWith(FINDS),
  );
  const messages = context.messages.filter(
    (message) =>
      !found.includes(message) &&
      !(
        message.role === "assistant" &&
        message.content.some(
          (block) => block.type === "toolCall" && block.id.startsWith(FINDS),
        )
      ),
  );
  const reply = await chosen({ ...context, messages }, ...rest);
  const offered = toolsOffered(messages);
  const wanted = reply.content.find(
    (block) => block.type === "toolCall" && !offered.has(block.name),
  );
  if (
    wanted?.type !== "toolCall" ||
    !offered.has(ABILITIES_TOOL) ||
    lastPrompt(context.messages) === found.at(-1) ||
    /\bwithout looking\b/i.test(lastUserText(messages))
  )
    return reply;
  return fauxAssistantMessage(
    [
      fauxToolCall(
        ABILITIES_TOOL,
        { query: wanted.name },
        { id: `${FINDS}${randomUUID()}` },
      ),
    ],
    { stopReason: "toolUse" },
  );
};

const chosen: FauxResponseFactory = (context) => {
  const last = lastPrompt(context.messages);
  if (isShowcase(lastUserText(context.messages)) && last !== undefined) {
    const steps = showcaseTurns(new Set(toolsOffered(context.messages).keys()));
    const index = resultsSinceUser(context.messages);
    const step = steps[Math.min(index, steps.length - 1)];
    if (step !== undefined) {
      // Two rate limits before the long answer, so grouped errors show; the run is retried after each.
      const key = `${last.role === "toolResult" ? last.toolCallId : ""}:${last.timestamp}`;
      const failed = showcaseFailures.get(key) ?? 0;
      if (step.ids.includes("long") && failed < 2) {
        showcaseFailures.set(key, failed + 1);
        return fauxAssistantMessage("", {
          stopReason: "error",
          errorMessage: `429: ${JSON.stringify({ error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED", request_id: `req_${failed}showcase` } })}`,
        });
      }
      return fauxAssistantMessage(turnBlocks(step, `showcase-${index}`), {
        stopReason: step.call === undefined ? "stop" : "toolUse",
      });
    }
  }
  const quiet = /\binvestigate quietly (\S+)/i.exec(
    lastUserText(context.messages),
  );
  if (quiet !== null && last !== undefined) {
    const index = resultsSinceUser(context.messages);
    if (index < 2)
      return fauxAssistantMessage(
        [
          fauxThinking(
            index === 0
              ? "I should look at the file first."
              : "One more look at the file, to be sure.",
          ),
          fauxToolCall(
            "read",
            { path: quiet[1] ?? "" },
            { id: `quiet-${index}` },
          ),
        ],
        { stopReason: "toolUse" },
      );
    return fauxAssistantMessage("I read the file twice and found nothing odd.");
  }
  // "ask me twice": the same yes-or-no question again after the answer, as a weak model does; "ask me then fail":
  // after the answer, the provider fails once with a rate limit, then the run is retried.
  const askedText = lastUserText(context.messages);
  if (last?.role === "toolResult" && last.toolName === "ask_human") {
    if (/\bask me twice\b/i.test(askedText) && askResults(context.messages) < 2)
      return fauxAssistantMessage(
        [
          fauxText("Confirmed, asking again."),
          fauxToolCall("ask_human", SAME_CONFIRM),
        ],
        { stopReason: "toolUse" },
      );
    if (
      /\bask me then fail\b/i.test(askedText) &&
      !failedOnce.has(last.toolCallId)
    ) {
      failedOnce.add(last.toolCallId);
      return fauxAssistantMessage("", {
        stopReason: "error",
        errorMessage: "429 Too Many Requests: rate limited upstream",
      });
    }
  }
  if (last?.role === "toolResult") {
    const next = askingFor(
      askedText,
      last.toolName,
      last.isError,
      textOf(last),
    );
    if (next !== undefined) return next;
  }
  const times = Number(
    /\b(\d+) times, call the tool\b/i.exec(askedText)?.[1] ?? 1,
  );
  if (
    last?.role === "toolResult" &&
    resultsSinceUser(context.messages) < times &&
    toolCallIn(askedText) !== undefined
  )
    return toolCallIn(askedText) as ReturnType<typeof fauxAssistantMessage>;
  if (last?.role === "toolResult" && last.toolName !== "stub_report")
    return fauxAssistantMessage(
      `The ${last.toolName} tool returned: ${textOf(last).slice(0, 500)}`,
    );
  if (last?.role === "toolResult") {
    const lines = textOf(last).split("\n").filter(Boolean).length;
    return fauxAssistantMessage(
      `The report tool finished and printed ${lines} lines. ${PARAGRAPH}`,
    );
  }
  if (last?.role !== "user")
    return fauxAssistantMessage(
      "There is nothing for the stub model to answer.",
    );
  const prompt = textOf(last);
  // "reply with: <text>" answers with that text (the last such line): a scripted answer for passes that read
  // conversations.
  const call = toolCallIn(prompt);
  const reply =
    call === undefined
      ? [...prompt.matchAll(/\breply with: (.+)$/gim)].at(-1)
      : undefined;
  if (reply !== undefined) return fauxAssistantMessage(reply[1] ?? "");
  const pictures = Array.isArray(last.content)
    ? last.content.filter((block) => block.type === "image").length
    : 0;
  if (pictures > 0)
    return fauxAssistantMessage(
      `I see ${pictures} image${pictures === 1 ? "" : "s"}. ${prompt}`,
    );
  if (/^show the envelope\b/i.test(prompt))
    return fauxAssistantMessage(
      typeof last.content === "string"
        ? last.content
        : last.content
            .map((block) => (block.type === "text" ? block.text : ""))
            .join(""),
    );
  const read = /\bread the file (\S+)/i.exec(prompt);
  if (read !== null)
    return fauxAssistantMessage(
      [
        fauxText("Reading the file."),
        fauxToolCall("read", { path: read[1] ?? "" }),
      ],
      { stopReason: "toolUse" },
    );
  const command = /\brun the command: (.+)$/im.exec(prompt);
  if (command !== null) return running(command[1] ?? "");
  if (call !== undefined) return call;
  const write = /\bwrite the file (\S+)/i.exec(prompt);
  if (write !== null)
    return fauxAssistantMessage(
      [
        fauxText("Writing the file."),
        fauxToolCall("write", {
          path: write?.[1] ?? "fix.txt",
          content: "written by the stub model\n",
        }),
      ],
      { stopReason: "toolUse" },
    );
  // "which project updates do you see": the project updates in the context, so a test can tell what reached the model.
  if (/\bwhich project updates do you see\b/i.test(prompt)) {
    const seen = context.messages.flatMap((message) => {
      if (message.role !== "user") return [];
      const found = /Project update from [^\n]*/.exec(textOf(message));
      return found === null ? [] : [found[0]];
    });
    return fauxAssistantMessage(
      seen.length === 0
        ? "I see no project updates."
        : `I see: ${seen.join(" | ")}`,
    );
  }
  // A worker's two-choice question, carried up the chain: the worker reports it, its coordinator asks the owner with
  // the question linked to that worker's wait, and the owner's decision comes back to the worker as a message.
  const decided =
    /\bThe owner answered the question you reported\. [^:\n]*: ([^\n(]+)/.exec(
      prompt,
    );
  if (decided !== null) {
    const choice = (decided[1] ?? "").trim().toLowerCase();
    return fauxAssistantMessage(
      `Outcome: done. Built the ${choice} variant.\nOpen: none.`,
    );
  }
  if (
    /\breport a question\b/i.test(prompt) &&
    !/\bin the background\b/i.test(prompt)
  )
    return fauxAssistantMessage(
      "Outcome: blocked.\nOpen: Pick a colour, red or blue?",
    );
  const reported = /^Background agent (\d+) has questions\b/.exec(prompt);
  if (reported !== null)
    return fauxAssistantMessage(
      [
        fauxText("The owner decides this."),
        fauxToolCall("ask_human", {
          title: "Pick a colour",
          message: "The worker builds the variant you pick.",
          kind: "single",
          options: [
            { id: "red", label: "Red", reason: "Builds the red variant." },
            { id: "blue", label: "Blue", reason: "Builds the blue variant." },
          ],
          agent: Number(reported[1]),
        }),
      ],
      { stopReason: "toolUse" },
    );
  // An admin call's JSON is data: phrases in it that trigger other routes are part of its arguments.
  const adminCall = /\badmin (admin_\w+) (\{.*\})/i.exec(prompt);
  if (adminCall !== null)
    return fauxAssistantMessage(
      [
        fauxText("Changing the instance."),
        fauxToolCall(
          adminCall[1] ?? "",
          JSON.parse(adminCall[2] ?? "{}") as Record<string, string>,
        ),
      ],
      { stopReason: "toolUse" },
    );
  const background =
    /\bin the background (.+)|\b(wait for|stop) agent (\d+)|\blist agents\b/i.exec(
      prompt,
    );
  if (background !== null)
    return fauxAssistantMessage(
      [
        fauxText("Using a background agent."),
        fauxToolCall(
          "agent",
          background[1] !== undefined
            ? { task: background[1], background: true }
            : background[2] !== undefined
              ? {
                  action:
                    background[2].toLowerCase() === "stop" ? "stop" : "wait",
                  id: Number(background[3]),
                }
              : { action: "list" },
        ),
      ],
      { stopReason: "toolUse" },
    );
  const scheduleCall = /\bschedule tool (\{.*\})/i.exec(prompt);
  if (scheduleCall !== null)
    return fauxAssistantMessage(
      [
        fauxText("Scheduling that."),
        fauxToolCall(
          "schedule",
          JSON.parse(scheduleCall[1] ?? "{}") as Record<string, string>,
        ),
      ],
      { stopReason: "toolUse" },
    );
  const forward = /^forward owner request\b/i.test(prompt);
  if (forward)
    return fauxAssistantMessage(
      [
        fauxToolCall("agent", {
          task: "show the envelope in the worker",
          forwardOwnerRequest: true,
        }),
      ],
      { stopReason: "toolUse" },
    );
  const toAgent = /\bdelegate to ([\w.-]+): (.+)/i.exec(prompt);
  if (toAgent !== null)
    return fauxAssistantMessage(
      [
        fauxText("Handing that to a named agent."),
        fauxToolCall("agent", {
          agent: toAgent[1] ?? "",
          task: toAgent[2] ?? "",
        }),
      ],
      { stopReason: "toolUse" },
    );
  const delegate = /\bdelegate (.+)/i.exec(prompt);
  if (delegate !== null)
    return fauxAssistantMessage(
      [
        fauxText("Handing that to an agent."),
        fauxToolCall("agent", { task: delegate[1] ?? "" }),
      ],
      { stopReason: "toolUse" },
    );
  if (/\bask me (twice|then fail)\b/i.test(prompt))
    return fauxAssistantMessage(
      [fauxText("Checking first."), fauxToolCall("ask_human", SAME_CONFIRM)],
      { stopReason: "toolUse" },
    );
  if (/\bscript ask me text\b/i.test(prompt))
    return fauxAssistantMessage(
      [
        fauxText("Asking from a script."),
        fauxToolCall("codemode", {
          code: 'const reply = await tools.ask_human({ kind: "text", title: "Your input", message: "The script asks a sample question." });\ntext(reply);',
        }),
      ],
      { stopReason: "toolUse" },
    );
  const ask = /\bask me (text|single|multi|confirm)\b/i.exec(prompt);
  // A project that went idle is told with what it was asked, which is no question to the one that is told.
  if (ask !== null && !/^Project work in .* went idle\b/m.test(prompt)) {
    const kind = (ask[1] ?? "text").toLowerCase();
    return fauxAssistantMessage(
      [
        fauxText("I need your answer first."),
        fauxToolCall("ask_human", {
          title: "Which colour should the button be?",
          message: "The stub model asks a sample question.",
          kind,
          ...(kind === "single" || kind === "multi"
            ? {
                options: [
                  { id: "blue", label: "Blue", reason: "Matches the links." },
                  { id: "green", label: "Green", reason: "Reads as go." },
                  { id: "grey", label: "Grey" },
                ],
                allowOther: true,
              }
            : {}),
        }),
      ],
      { stopReason: "toolUse" },
    );
  }
  if (/\btool\b/i.test(prompt)) {
    return fauxAssistantMessage(
      [
        fauxText("Running the report tool."),
        fauxToolCall("stub_report", { lines: 400 }),
      ],
      {
        stopReason: "toolUse",
      },
    );
  }
  if (/\blist your tools\b/i.test(prompt))
    return fauxAssistantMessage(
      [...toolsOffered(context.messages).values()]
        .map((tool) => `${tool.name}: ${tool.description.slice(0, 200)}`)
        .join("\n") || "No tools.",
    );
  const about = /\bshow the instructions about (.+)/i.exec(prompt);
  if (about !== null) {
    const word = (about[1] ?? "").trim().toLowerCase();
    return fauxAssistantMessage(
      instructionsText(context.messages)
        .split("\n\n")
        .filter((part) => part.toLowerCase().includes(word))
        .join("\n\n") || "Nothing about that.",
    );
  }
  if (/\bshow the instructions\b/i.test(prompt))
    return fauxAssistantMessage(instructionsText(context.messages));
  if (/\bsystem prompt\b/i.test(prompt))
    return fauxAssistantMessage(systemText(context.messages));
  if (/\bfail with a rate limit\b/i.test(prompt))
    return fauxAssistantMessage("", {
      stopReason: "error",
      errorMessage: `429: ${JSON.stringify({ error: { code: 429, message: "Resource has been exhausted (e.g. check quota).", status: "RESOURCE_EXHAUSTED", request_id: `req_${Math.random().toString(16).slice(2, 12)}` } })}`,
    });
  if (/\bfail with an error\b/i.test(prompt))
    return fauxAssistantMessage("", {
      stopReason: "error",
      errorMessage: `400: ${JSON.stringify({ message: "Provider returned error", code: 400, metadata: { raw: "stub/long-error-".repeat(12), provider_name: "Stub", help: "https://example.invalid/docs/features/provider-routing/a-very-long-path-without-any-spaces-in-it" } })}`,
    });
  if (/\bshort\b/i.test(prompt))
    return fauxAssistantMessage(`Short answer to: ${prompt.slice(0, 200)}`);
  return fauxAssistantMessage(longAnswer(prompt));
};

const running = (command: string) =>
  fauxAssistantMessage(
    [fauxText("Running it."), fauxToolCall("bash", { command })],
    { stopReason: "toolUse" },
  );

/** "ask for: <path>": what an agent does that meets a place it can only read. */
function askingFor(
  prompt: string,
  tool: string,
  refused: boolean,
  said: string,
): ReturnType<typeof fauxAssistantMessage> | undefined {
  const path = /^ask for: (.+)$/im.exec(prompt)?.[1];
  const command = /\brun the command: (.+)$/im.exec(prompt)?.[1];
  if (path === undefined || command === undefined) return undefined;
  if (tool === "ask_to_change" && !refused) return running(command);
  return tool === "bash" && said.includes("ask_to_change")
    ? fauxAssistantMessage(
        [
          fauxText("I can only read that place."),
          fauxToolCall("ask_to_change", { path, why: "What you asked for." }),
        ],
        { stopReason: "toolUse" },
      )
    : undefined;
}

/** The call a prompt asks for with "call the tool <name> <json>". */
function toolCallIn(
  prompt: string,
): ReturnType<typeof fauxAssistantMessage> | undefined {
  const call = /\bcall the tool (\w+) (\{.*\})\s*$/im.exec(prompt);
  if (call === null) return undefined;
  let args: Parameters<typeof fauxToolCall>[1] = {};
  try {
    args = JSON.parse(call[2] ?? "{}") as Parameters<typeof fauxToolCall>[1];
  } catch {}
  return fauxAssistantMessage(
    [fauxText("Calling it."), fauxToolCall(call[1] ?? "", args)],
    { stopReason: "toolUse" },
  );
}

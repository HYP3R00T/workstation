// What Workstation tells Claude Code besides the person's words: how its tools go by another name there, and what
// happened while a session was away.
import { textIn } from "./transcript.ts";
import type { Behind } from "./under-way.ts";

/** `agent` of a conversation whose agents run inside Claude Code. */
const HELPERS = `- \`agent\` is your own Agent, and an agent named in these instructions, such as the \`agent\` argument, is its \`subagent_type\`. It starts with nothing but your prompt, so put all it needs in there. When it cannot run, tell the person so, and do not do its part as if it had. SendMessage with an agent's agentId tells it more while it runs in the background, and has one that ended or was cut off go on with all it knows.`;
/** `agent` of one whose agents are Workstation's. */
const THREADS =
  "- `agent` is mcp__ws__agent: it starts an agent of Workstation's, with a conversation of its own that the person can open. Claude Code's own Agent and SendMessage are not here.";

/** Added to the instructions, which speak of Workstation's tools by Workstation's names. */
export const toolNames = (
  threads: boolean,
): string => `# Tools in this conversation
You work inside Workstation, which runs you and shows the person what you do.
- Where these instructions, a skill or a message name one of the tools \`read\`, \`write\`, \`edit\`, \`bash\`, \`web_fetch\` or \`web_search\`, that is your own Read, Write, Edit, Bash, WebFetch or WebSearch.
${threads ? THREADS : HELPERS}
- Workstation's other tools are called mcp__ws__<name>: \`ask_human\` is mcp__ws__ask_human. Those you do not see yet, ToolSearch finds. There is no \`abilities\` and no \`codemode\` here.
- A command starts in the conversation's folder each time: a \`cd\` does not last.
- ${threads ? "Commands" : "Commands and agents"} run while you wait: \`run_in_background\` does nothing. When the person writes meanwhile, Workstation moves what runs to the background so that you can read them, and tells you when it ends. Read their message first. Do not start the same work again. Where a notice says that background work did not finish before the session ended, but Workstation told you of its end, Workstation is right.
- A service such as mail that is not connected, or asks for a sign-in, is connected by the person in Workstation: Preferences, MCPs. Send them there, not to /mcp or a terminal. Tools called mcp__<service>__<name>, without ws, are of Claude Code's own services: conversations on a provider's model do not have them. For work that has to run on both, have the person connect one of the services that are ready there.
- What you remember, schedule or ask the person goes through Workstation's tools only.
- A message may begin with a <workstation-update>: that part comes from Workstation, not from the person.`;

/** The same for an agent of the owner's that runs as a helper. */
export const HELPER_TOOLS = `# Tools for this task
Where these instructions or the task name one of the tools \`read\`, \`write\`, \`edit\`, \`bash\`, \`web_fetch\` or \`web_search\`, that is your own Read, Write, Edit, Bash, WebFetch or WebSearch, as far as you have it. You have none of Workstation's other tools: say in your report what should be done with them.`;
/** And for one whose file has it start others. */
export const LEADS =
  "You may start other agents: `agent` is your own Agent, and an agent's name its `subagent_type`. Each starts with nothing but your prompt. When one cannot run, say so in your report.";

export const GO_ON = "Go on from where you stopped.";
/** After a stop or a restart in the middle of its steps. */
export const CUT_OFF =
  "<workstation-update>\nYour last steps were cut off, and nothing you started then is running any more. What is done is done: do none of it again. An error from that moment about a hook or a refused connection is part of the same interruption. It is over, so leave it out of your answer.\n</workstation-update>";

/** After it was started again in the middle of a turn, because it cannot be given a tool while it runs. */
export const STARTED_AGAIN =
  "<workstation-update>\nYou were started again to get the tools that were just switched on. Your last steps are done: do none of them again. An error from that moment about a hook or a refused connection is part of the same change, so leave it out of your answer.\n</workstation-update>";

/** What ended with the process it ran in. */
export function cutOffWith(behind: readonly Behind[]): string {
  const agents = behind.filter(({ agent }) => agent);
  const others = behind.filter(({ agent }) => !agent);
  return [
    "This was cut off, because Claude Code was started again or ended while it ran:",
    ...agents.map(
      ({ id, title }) => `- the agent for "${title}" (agentId: ${id})`,
    ),
    ...others.map(({ title }) => `- the command "${title}"`),
    ...(agents.length === 0
      ? []
      : [
          "Unless the person has called it off, start the work of each anew with `agent` now: put all it needs in the task, and say that it was cut off before and should first look at how far it got.",
        ]),
    ...(others.length === 0
      ? []
      : ["Look at what a command did before you run it again."]),
  ].join("\n");
}

export const TOOLS_LATER =
  "What was just switched on reaches you once your agents have ended: starting you again now would cut them off.";

export const nowOn = (names: readonly string[]): string =>
  `Switched on for you now: ${names.join(", ")}.`;

/** Why it may not take a step that only its helpers may. */
export const notForYou = (tool: string): string =>
  `${tool} is switched off for you in this conversation.`;
export const notForHelpers = (tool: string): string =>
  `${tool} is switched off for helpers here. Say in your report what should be done with it.`;

/** Why an agent may not use a tool of a service Claude Code is connected to. */
export const notInItsFile = (tool: string): string =>
  `Your agent file does not let you use ${tool}. Do not look for another way. If the work needs it, say so.`;

/** What a call came to that the session never heard of. */
export const cameTo = (tool: string, content: unknown): string =>
  `<workstation-update>\nYour call of ${tool} came to this:\n${textIn(content)}\n</workstation-update>`;

/** What the person wrote while it worked, which reaches it with the results of its steps. */
export const written = (text: string): string =>
  `The person wrote this while you worked. Take it into account now:\n${text}`;

/** A hook of the owner's changed a step in a way its tool has no word for. */
export const CHANGE_LOST =
  "A hook of the person's changed this step in a way that this tool cannot take, so it did not run. Do it another way, such as with a command, or tell the person.";
export const NOT_BEGUN =
  "Workstation was restarted before this step began. It did not run.";
export const UNKNOWN_END =
  "Workstation was restarted while this step ran, and what came of it was not saved. It may be done, half done or not done: look before you do it again.";

// What people ask for in their own words, and what an agent should reach for. The search for abilities is checked on
// it with every test run (agent/builtins/abilities/requests.test.ts), and a real model on demand (live/requests.live.ts).

export type Request = {
  /** The owner's words. */
  say: string;
  /** Any one of these is right: a tool's name or a skill's. */
  reach: string[];
  /** It stops on a card for the owner before anything is made or changed. */
  asks?: true;
  /** Asked of a real model too. The others would reach outside, or need more set up. */
  real?: true;
};

export const REQUESTS: Request[] = [
  {
    say: "Remind me every Monday at nine to water the plants",
    reach: ["schedule"],
    real: true,
  },
  {
    say: "I want a small app with a screen to plan my videos",
    reach: ["build-studio", "workstation"],
  },
  {
    say: "Make a tool that tells me the weather in a city",
    reach: ["make", "workstation"],
    asks: true,
    real: true,
  },
  {
    say: "Run the formatter by itself after every edit, with a hook",
    reach: ["workstation", "make"],
  },
  {
    say: "Here is a job I repeat: write it down as a skill",
    reach: ["make", "workstation"],
  },
  {
    say: "Connect my GitHub account through an MCP server",
    reach: ["make"],
  },
  {
    say: "Where did we talk about caching in a past conversation?",
    reach: ["search_conversations"],
    real: true,
  },
  {
    say: "Show me a mock-up of the booking page, only to look at",
    reach: ["show_artifact", "artifact"],
  },
  { say: "Draw a picture of a lighthouse", reach: ["generate_image"] },
  { say: "Which models can I use?", reach: ["list_models"], real: true },
  {
    say: "I need to give you an API key for the weather service",
    reach: ["ask_secret"],
    asks: true,
    real: true,
  },
  { say: "Start afresh with a clean context", reach: ["start_afresh"] },
];

// What is in the owner's folder, with a real example of each kind of file. The formats are those the app reads.

export interface Kept {
  folder: string;
  about: string;
  file: string;
  language: "md" | "astro" | "json" | "ts";
  text: string;
}

export const FOLDER: Kept[] = [
  {
    folder: "projects",
    about: "What every agent in a project reads first",
    file: "projects/portfolio-site/notes.md",
    language: "md",
    text: `- The site is plain HTML. Keep it without a build step.
- Photos go in \`photos/\`, at most 1600 pixels wide.
- Test on Safari too. The contact form broke there once.
- Prices are agreed by phone and never on the site.`,
  },
  {
    folder: "skills",
    about: "How you like things done",
    file: "skills/weekly-report/SKILL.md",
    language: "md",
    text: `---
name: weekly-report
description: 'Write the weekly report. Use on Fridays or when asked.'
---

# Weekly report

1. Read what was finished since last Friday.
2. Start with what the client can see.
3. Name what is late, and why. One page at most.`,
  },
  {
    folder: "agents",
    about: "Who does the work, and with what",
    file: "agents/proofreader.md",
    language: "md",
    text: `---
name: proofreader
description: 'Checks a finished text for mistakes.'
mode: ask
tools: read
---

You check a text for spelling, wrong facts and sentences
that take two readings. List what you found. Change nothing.`,
  },
  {
    folder: "tools",
    about: "Small programs agents can call",
    file: "tools/weather.md",
    language: "md",
    text: `---
label: Weather
description: Says the weather now in a city.
input:
  city: text, the city's name
run: bash
---

curl -sf --get "https://wttr.in/$INPUT_CITY" -d format=3`,
  },
  {
    folder: "hooks",
    about: "What must happen every time",
    file: "hooks/home-address.md",
    language: "md",
    text: `---
description: Keeps my home address out of messages.
on: before-prompt
do: decision
then: ask
say: This holds your home address.
---

Does this message contain my home address, 12 Elm Street?`,
  },
  {
    folder: "widgets",
    about: "Cards on your Home page",
    file: "widgets/studios.astro",
    language: "astro",
    text: `---
export const title = "Studios";
export const icon = "layout-grid";
export const size = [4, 2];
const { studios } = await widget.read("/api/studios");
---

{studios.map(({ name }) => <p>{name}</p>)}

<style>
  p { margin: 0 }
</style>`,
  },
  {
    folder: "studio",
    about: "Whole screens, each a folder of code",
    file: "studio/launch-board/studio.json",
    language: "json",
    text: `{
  "id": "launch-board",
  "name": "Launch board",
  "description": "What is left for the launch",
  "version": "0.1.0",
  "api": 1,
  "core": "core/index.ts",
  "web": "web/index.tsx"
}`,
  },
];

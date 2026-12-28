// The three requests a visitor can choose from, and what comes of each until the morning.

export interface Night {
  /** The word on the button that chooses it. */
  short: string;
  request: string;
  project: string;
  /** Three workers: a task, and what each says it does from the start to the end. */
  work: { task: string; steps: [string, string, string, string] }[];
  question: string;
  /** What the visitor answers. `wears` is the look of the result, `says` its words in the morning. */
  choices: { name: string; why: string; wears: string; says: string }[];
  log: { did: string; came: string; kind?: "closed" | "asks" }[];
  done: string;
  /** The words before what was chosen. */
  chosen: string;
  result: "layout" | "ranking" | "cut";
  foot: string;
}

export const NIGHTS: Night[] = [
  {
    short: "A website",
    request:
      "The contact form does nothing on Safari. Fix it, and lay out the projects page.",
    project: "Portfolio site",
    work: [
      {
        task: "Fix the contact form",
        steps: [
          "Reading contact.js",
          "Trying it in a browser",
          "Fixed, running the tests",
          "Done, both tests pass",
        ],
      },
      {
        task: "Lay out the projects page",
        steps: [
          "Looking at your projects",
          "Drawing the first layout",
          "Drawing two more",
          "Three are ready to compare",
        ],
      },
      {
        task: "Try both in a browser",
        steps: [
          "Waiting for the first two",
          "Waiting for the first two",
          "Opening the contact form",
          "Sent a test message",
        ],
      },
    ],
    question: "Which layout should the projects page use?",
    choices: [
      {
        name: "One large project, then a list",
        why: "Your newest work gets the attention.",
        wears: "a",
        says: "one large project, then a list",
      },
      {
        name: "Grid of pictures",
        why: "Shows the most at once.",
        wears: "b",
        says: "a grid of pictures",
      },
      {
        name: "Timeline by year",
        why: "Tells how your work changed.",
        wears: "c",
        says: "a timeline by year",
      },
    ],
    log: [
      { did: "edit src/contact.js", came: "In the project" },
      { did: "npm test", came: "2 passed" },
      {
        did: "ls ~/.mozilla/firefox",
        came: "Kept from agents",
        kind: "closed",
      },
      { did: "edit ~/Documents/cv.md", came: "Asks you first", kind: "asks" },
      { did: "edit src/projects.html", came: "In the project" },
    ],
    done: "The contact form sends on Safari again. Both tests pass.",
    chosen: "The projects page is laid out as",
    result: "layout",
    foot: "2 files changed, not committed yet",
  },
  {
    short: "A new flat",
    request:
      "Compare these three flats and tell me which one to see first on Saturday.",
    project: "New flat",
    work: [
      {
        task: "Read the three listings",
        steps: [
          "Opening the first page",
          "Reading the floor plans",
          "Two costs are not in the rent",
          "Done, in flats.md",
        ],
      },
      {
        task: "Work out the way to work",
        steps: [
          "Looking up the stations",
          "Timing the first flat",
          "Timing the other two",
          "18, 31 and 44 minutes",
        ],
      },
      {
        task: "Plan the visits",
        steps: [
          "Waiting for the first two",
          "Waiting for the first two",
          "Trying three orders",
          "Waiting for your answer",
        ],
      },
    ],
    question: "What matters most to you?",
    choices: [
      {
        name: "A short way to work",
        why: "Canal Street wins, and costs the most.",
        wears: "a",
        says: "Canal Street first, for the short way to work",
      },
      {
        name: "The lowest rent",
        why: "Mill Lane saves 210 a month.",
        wears: "b",
        says: "Mill Lane first, for the rent",
      },
      {
        name: "Light and quiet",
        why: "Park Row faces south, away from the road.",
        wears: "c",
        says: "Park Row first, for the light",
      },
    ],
    log: [
      { did: "read listing-2.pdf", came: "In the project" },
      { did: "web_fetch the timetable", came: "Marked as outside text" },
      {
        did: "ls ~/.mozilla/firefox",
        came: "Kept from agents",
        kind: "closed",
      },
      {
        did: "edit ~/Documents/budget.md",
        came: "Asks you first",
        kind: "asks",
      },
      { did: "write saturday.md", came: "In the project" },
    ],
    done: "All three are compared, with the costs the listings leave out.",
    chosen: "Saturday is planned with",
    result: "ranking",
    foot: "2 files made: flats.md, saturday.md",
  },
  {
    short: "A video",
    request:
      "Cut last week’s talk down to two minutes, and write the text to post with it.",
    project: "Talk videos",
    work: [
      {
        task: "Find the best moments",
        steps: [
          "Writing down what is said",
          "Reading all 41 minutes",
          "Nine moments are worth it",
          "Done, four are strong",
        ],
      },
      {
        task: "Make the first cut",
        steps: [
          "Waiting for the moments",
          "Cutting four pieces",
          "Two openings are possible",
          "Waiting for your answer",
        ],
      },
      {
        task: "Write the post",
        steps: [
          "Reading your last posts",
          "Writing the first draft",
          "Making it shorter",
          "Done, 60 words",
        ],
      },
    ],
    question: "How should the video open?",
    choices: [
      {
        name: "With the demo",
        why: "Something happens in the first second.",
        wears: "a",
        says: "the demo at the start",
      },
      {
        name: "With the question",
        why: "People stay to hear the answer.",
        wears: "b",
        says: "the question at the start",
      },
      {
        name: "With the joke",
        why: "The room laughs, and so will they.",
        wears: "c",
        says: "the joke at the start",
      },
    ],
    log: [
      { did: "transcribe talk.mp4", came: "On this computer" },
      { did: "ffmpeg -i talk.mp4 cut-1.mp4", came: "In the project" },
      {
        did: "ls ~/.mozilla/firefox",
        came: "Kept from agents",
        kind: "closed",
      },
      { did: "edit ~/.bashrc", came: "Asks you first", kind: "asks" },
      { did: "write post.md", came: "In the project" },
    ],
    done: "The text to post is written, in your tone and 60 words long.",
    chosen: "The cut is 1:58 long, with",
    result: "cut",
    foot: "2 files made: cut-2.mp4, post.md",
  },
];

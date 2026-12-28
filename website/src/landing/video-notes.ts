/** The example video's length in seconds, and the notes that are on it at first. */
export const LENGTH = 118;

export const NOTES = [
  { at: 14, text: "Start two seconds later" },
  { at: 63, text: "This part can go" },
];

export const clockOf = (seconds: number) =>
  `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}`;

/** What a visitor's own notes say, one after the other. */
export const YOURS = [
  "Hold this picture longer",
  "Bring the title in here",
  "Quieter from here on",
];

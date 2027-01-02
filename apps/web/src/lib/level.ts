// How full or busy something is, in four levels with one colour each: the computer's CPU and memory, a plan, and a
// conversation's context. The colours are --level-0 to --level-3 in styles/index.css.

export type Level = 0 | 1 | 2 | 3;

/** The level of a share in percent. */
export const levelOf = (percent: number): Level =>
  percent >= 92 ? 3 : percent >= 82 ? 2 : percent >= 70 ? 1 : 0;

/** The colour of a number at each level. A normal one has the colour of the words round it. */
export const LEVEL_TEXT: Record<Level, string> = {
  0: "",
  1: "text-level-1",
  2: "text-level-2",
  3: "text-level-3",
};

// Commands in a skill's text, which Claude Code runs by itself.

/** Whether its text has a command in the form that Claude Code runs before the model sees it, or anything close. */
export const startsPrograms = (text: string): boolean =>
  /!\s*`|`{3,}\s*!/.test(text);

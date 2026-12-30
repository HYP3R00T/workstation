// The one sign of a run at a set time that found nothing: its whole answer says so. Such a run wakes and alerts nobody.
const NOTHING_NEW = "Nothing new.";

/** How a prompt asks for it. */
export const SAY_NOTHING_NEW = `If there is nothing, answer with these two words only: ${NOTHING_NEW}`;

export const foundNothing = (answer: string): boolean =>
  /^\W*nothing new\W*$/i.test(answer);

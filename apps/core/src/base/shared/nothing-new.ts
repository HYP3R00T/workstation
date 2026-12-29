// The one sign of a run at a set time that found nothing: its whole answer says so. Such a run wakes and alerts nobody.
export const NOTHING_NEW = "Nothing new.";

export const foundNothing = (answer: string): boolean =>
  /^\W*nothing new\W*$/i.test(answer);

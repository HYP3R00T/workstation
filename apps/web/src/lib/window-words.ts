// What the thing you look at Workstation in is called: a browser with tabs, or the desktop app with its window. Texts are
// written for the browser, and `worded` puts them right in the app.
import { desktopApp } from "./desktop-app.ts";

const IN_APP: readonly (readonly [RegExp, string])[] = [
  [/\bThis browser\b/g, "This app"],
  [/\bthis browser\b/g, "this app"],
  [/\bThe browser\b/g, "The system"],
  [/\btab title\b/g, "window title"],
  [/\bthis tab\b/g, "this window"],
];

export const inApp = (text: string): string =>
  IN_APP.reduce((said, [from, to]) => said.replace(from, to), text);

export const worded = (text: string): string =>
  desktopApp === undefined ? text : inApp(text);

/** "this browser" or "this app", for a sentence. */
export const here = worded("this browser");
/** The same as a label. */
export const HERE = worded("This browser");

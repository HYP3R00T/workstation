// Every preference, declared once: a file for each page in pages/. Core validates writes against these declarations and
// the web app draws the Preferences page from them. Nothing here has dependencies, so the web app can import it without
// Zod.

export * from "./definition.ts";
export * from "./list.ts";
export {
  OTHER_CONVERSATIONS,
  OTHER_PROGRAMS,
  type OtherProgram,
} from "./pages/tools.ts";
export * from "./tabs.ts";
export * from "./values.ts";

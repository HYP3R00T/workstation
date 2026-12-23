// Checks spelling in the owner's page, once the page says that they want it (Preferences, Appearance). Chromium brings
// no dictionary: it gets the one for the computer's language from Google (redirector.gvt1.com) the first time.
import type {
  ContextMenuParams,
  MenuItemConstructorOptions,
  Session,
  WebContents,
} from "electron";
import { app } from "electron";
import { dictionariesFor } from "./dictionaries.ts";

/** Where Chromium gets its dictionaries, and an address of this computer where nothing answers. */
const GOOGLE = "https://redirector.gvt1.com/edgedl/chrome/dict/";
const NOWHERE = "http://127.0.0.1:1/";

/**
 * Before there is a page: Chromium gets a dictionary with the first page that could need one, whatever the owner chose,
 * and it does not go through the requests that guard.ts refuses.
 */
export function holdDictionaries(session: Session): void {
  session.setSpellCheckerDictionaryDownloadURL(NOWHERE);
  session.setSpellCheckerEnabled(false);
}

export function checkSpelling(session: Session, on: boolean): void {
  session.setSpellCheckerEnabled(on);
  if (!on) return;
  session.setSpellCheckerDictionaryDownloadURL(GOOGLE);
  // Named anew, and only once it is on: otherwise it does not look again after it found nothing.
  session.setSpellCheckerLanguages([]);
  session.setSpellCheckerLanguages(
    dictionariesFor(
      app.getPreferredSystemLanguages(),
      session.availableSpellCheckerLanguages,
    ),
  );
}

/** What the right mouse button offers on a misspelt word. */
export function spellingItems(
  page: WebContents,
  { misspelledWord, dictionarySuggestions }: ContextMenuParams,
): MenuItemConstructorOptions[] {
  if (misspelledWord === "") return [];
  return [
    ...dictionarySuggestions.slice(0, 5).map((word) => ({
      label: word,
      click: () => page.replaceMisspelling(word),
    })),
    ...(dictionarySuggestions.length === 0
      ? [{ label: "No suggestions", enabled: false }]
      : []),
    {
      label: "Add to dictionary",
      click: () =>
        void page.session.addWordToSpellCheckerDictionary(misspelledWord),
    },
    { type: "separator" },
  ];
}

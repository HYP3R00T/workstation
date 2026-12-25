import assert from "node:assert/strict";
import { afterEach, beforeEach, test, vi } from "vitest";

/** A window's storage, and what its pages listen to. */
class Storage {
  #room: number;
  constructor(room = Number.POSITIVE_INFINITY) {
    this.#room = room;
  }
  getItem(key: string): string | null {
    return (this as unknown as Record<string, string>)[key] ?? null;
  }
  setItem(key: string, value: string): void {
    if (value.length > this.#room) throw new Error("QuotaExceededError");
    (this as unknown as Record<string, string>)[key] = value;
  }
  removeItem(key: string): void {
    delete (this as unknown as Record<string, string>)[key];
  }
}

/** Opens the page anew on the same storage. */
async function openPage(storage: Storage) {
  vi.resetModules();
  const page = new EventTarget();
  vi.stubGlobal("window", page);
  vi.stubGlobal("document", new EventTarget());
  vi.stubGlobal("localStorage", storage);
  vi.stubGlobal("sessionStorage", new Storage());
  const drafts = await import("./drafts.ts");
  const messages = await import("./message-drafts.ts");
  return { page, ...drafts, ...messages };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test("what is typed outlives the page, also when it goes right after a key", async () => {
  const storage = new Storage();
  const first = await openPage(storage);
  first.changeMessage(first.HOME, () => ({ text: "one" }));
  first.changeMessage(first.conversationPlace(5), () => ({ text: "two" }));
  assert.deepEqual(Object.keys(storage), []);
  first.page.dispatchEvent(new Event("pagehide"));
  const next = await openPage(storage);
  assert.equal(next.messageDraft(next.HOME).text, "one");
  assert.equal(next.messageDraft(next.conversationPlace(5)).text, "two");
  assert.equal(next.messageDraft(next.conversationPlace(6)).text, "");
});

test("a sent message leaves nothing behind", async () => {
  const storage = new Storage();
  const { changeMessage, dropMessage, HOME } = await openPage(storage);
  changeMessage(HOME, () => ({ text: "one" }));
  vi.runAllTimers();
  assert.equal(Object.keys(storage).length, 1);
  dropMessage(HOME);
  vi.runAllTimers();
  assert.deepEqual(Object.keys(storage), []);
});

test("another window's change shows here, but not over what was just typed", async () => {
  const { page, changeMessage, messageDraft, HOME, writeDrafts } =
    await openPage(new Storage());
  const said = (text: string | null) =>
    page.dispatchEvent(
      Object.assign(new Event("storage"), {
        key: "workstation.draft.message:home",
        newValue:
          text === null
            ? null
            : JSON.stringify({ text, images: [], files: [] }),
      }),
    );
  said("there");
  assert.equal(messageDraft(HOME).text, "there");
  changeMessage(HOME, () => ({ text: "here" }));
  said(null);
  assert.equal(messageDraft(HOME).text, "here");
  writeDrafts();
  said(null);
  assert.equal(messageDraft(HOME).text, "");
});

test("a message that did not go out goes before what was typed since", async () => {
  const { changeMessage, giveBackMessage, messageDraft, HOME } = await openPage(
    new Storage(),
  );
  giveBackMessage(HOME, "first");
  assert.equal(messageDraft(HOME).text, "first");
  changeMessage(HOME, () => ({ text: "since" }));
  giveBackMessage(HOME, "first");
  assert.equal(messageDraft(HOME).text, "first\n\nsince");
});

test("a text a studio offers goes before what is typed, once, and drops none of it", async () => {
  const { changeMessage, messageDraft, offerMessage, HOME } = await openPage(
    new Storage(),
  );
  offerMessage(HOME, "$skill Do this\n");
  assert.equal(messageDraft(HOME).text, "$skill Do this\n");
  changeMessage(HOME, () => ({ text: "but shorter" }));
  offerMessage(HOME, "$skill Do this\n");
  offerMessage(HOME, "$skill Do this\n");
  assert.match(messageDraft(HOME).text, /^\$skill Do this\s+but shorter$/);
});

test("what is typed before the conversation is known goes along to it", async () => {
  const page = await openPage(new Storage());
  const five = page.conversationPlace(5);
  page.changeMessage(page.NOT_PLACED, () => ({ text: "early" }));
  page.placeMessage(five);
  page.placeMessage(page.HOME);
  assert.equal(page.messageDraft(five).text, "early");
  assert.equal(page.messageDraft(page.HOME).text, "");
});

test("without room it stays on the page, and says so", async () => {
  const { changeMessage, draftsWritten, messageDraft, HOME, writeDrafts } =
    await openPage(new Storage(100));
  changeMessage(HOME, () => ({ text: "x".repeat(200) }));
  writeDrafts();
  assert.equal(draftsWritten(), false);
  assert.equal(messageDraft(HOME).text.length, 200);
  changeMessage(HOME, () => ({ text: "x" }));
  writeDrafts();
  assert.equal(draftsWritten(), true);
});

test("a draft that cannot be read is no draft", async () => {
  const storage = new Storage();
  storage.setItem("workstation.draft.message:home", "{");
  const { messageDraft, HOME } = await openPage(storage);
  assert.equal(messageDraft(HOME).text, "");
});

import assert from "node:assert/strict";
import type { Session } from "electron";
import { describe, test, vi } from "vitest";
import { guardSession } from "./guard.ts";

vi.mock("electron", () => ({ shell: {} }));

const ORIGIN = "http://127.0.0.1:5173";
const STUDIO = `${ORIGIN}/studio-frame.html`;

type Details = { isMainFrame: boolean; requestingUrl: string };

/** What a guarded session answers when a page asks for `what`. */
function guarded(isOwn = false) {
  let ask: (
    page: unknown,
    what: string,
    answer: (yes: boolean) => void,
    details: Details,
  ) => void = () => {};
  const session = {
    webRequest: { onBeforeRequest: () => {} },
    setPermissionRequestHandler: (handler: typeof ask) => {
      ask = handler;
    },
    setPermissionCheckHandler: () => {},
    setDevicePermissionHandler: () => {},
    on: () => {},
    setSpellCheckerDictionaryDownloadURL: () => {},
    setSpellCheckerEnabled: () => {},
  };
  guardSession(
    session as unknown as Session,
    () => ORIGIN,
    "file:///app/",
    isOwn,
  );
  return (what: string, requestingUrl: string, isMainFrame = false) => {
    let said: boolean | undefined;
    ask(
      {},
      what,
      (yes) => {
        said = yes;
      },
      { isMainFrame, requestingUrl },
    );
    return said;
  };
}

describe("what a frame in the desktop app may ask for", () => {
  const ask = guarded();

  test("a studio's screen may fill the screen", () => {
    assert.equal(ask("fullscreen", STUDIO), true);
  });

  test("and nothing else", () => {
    for (const what of [
      "notifications",
      "clipboard-sanitized-write",
      "clipboard-read",
      "screen-wake-lock",
      "media",
      "geolocation",
      "pointerLock",
      "openExternal",
    ])
      assert.equal(ask(what, STUDIO), false, what);
  });

  test("no other frame may fill the screen", () => {
    for (const url of [
      `${ORIGIN}/`,
      `${ORIGIN}/api/conversations/1/messages/2/cards/3`,
      `${ORIGIN}/api/widgets/1/page`,
      `${ORIGIN}/api/files/raw?path=a.html&scripts=1`,
      `${ORIGIN}/api/files/media?path=studio-frame.html`,
      `${ORIGIN}/a/studio-frame.html`,
      "http://127.0.0.1:5174/studio-frame.html",
      "https://example.com/studio-frame.html",
      "file:///app/studio-frame.html",
      "about:srcdoc",
      "",
    ])
      assert.equal(ask("fullscreen", url), false, url);
  });

  test("the app's own small pages may ask for nothing", () => {
    assert.equal(guarded(true)("fullscreen", STUDIO), false);
  });

  test("the page itself keeps what it had", () => {
    assert.equal(ask("fullscreen", `${ORIGIN}/`, true), true);
    assert.equal(ask("notifications", `${ORIGIN}/`, true), true);
    assert.equal(ask("geolocation", `${ORIGIN}/`, true), false);
    assert.equal(ask("fullscreen", "https://example.com/", true), false);
  });
});

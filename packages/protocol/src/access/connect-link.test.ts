// The link in the QR code says the same to whoever reads it, and what it may not say is no link.
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  CONNECT_PAGE,
  CONNECT_SCHEME,
  CONNECT_SCHEME_DEV,
  type ConnectLink,
  connectLink,
  isPrivateAddress,
  readConnectLink,
} from "./connect-link.ts";

const LINK: ConnectLink = {
  name: "Desk & chair",
  code: "c".repeat(43),
  home: ["192.168.1.20:7443", "10.0.0.4:7443"],
  pin: "p".repeat(43),
  away: "https://desk.example.ts.net",
};

test("a link is read as it was made, by the website's address and those of both apps", () => {
  for (const page of [CONNECT_PAGE, CONNECT_SCHEME, CONNECT_SCHEME_DEV])
    assert.deepEqual(readConnectLink(connectLink(LINK, page)), LINK);
  const { away: _, ...home } = LINK;
  assert.deepEqual(readConnectLink(connectLink(home)), home);
  const { pin: _pin, ...away } = { ...LINK, home: [] };
  assert.deepEqual(readConnectLink(connectLink({ ...LINK, home: [] })), away);
});

test("everything is after the #", () => {
  assert.equal(connectLink(LINK).split("#")[0], CONNECT_PAGE);
  assert.equal(new URL(connectLink(LINK)).search, "");
});

test("what is no link of Workstation's is refused", () => {
  const changed = (change: Partial<ConnectLink>) =>
    readConnectLink(connectLink({ ...LINK, ...change }));
  assert.equal(changed({ home: ["8.8.8.8:7443"] }), undefined);
  assert.equal(changed({ home: ["127.0.0.1:7443"] }), undefined);
  assert.equal(changed({ home: ["192.168.1.20"] }), undefined);
  assert.equal(changed({ home: ["desk.local:7443"] }), undefined);
  assert.equal(changed({ pin: "short" }), undefined);
  assert.equal(changed({ code: "short" }), undefined);
  assert.equal(changed({ away: "https://me@desk.example" }), undefined);
  assert.equal(changed({ away: "https://desk.example/page" }), undefined);
  const { away: _, ...nowhere } = { ...LINK, home: [] };
  assert.equal(readConnectLink(connectLink(nowhere)), undefined);
  const text = connectLink(LINK);
  assert.equal(
    readConnectLink(text.replace("workstation.hyperoot.dev", "example.com")),
    undefined,
  );
  assert.equal(readConnectLink("https://example.com"), undefined);
  assert.equal(readConnectLink(`${CONNECT_PAGE}#v=1&n=%E0%A4%A`), undefined);
  assert.equal(readConnectLink(text.replace("v=1", "v=2")), "newer");
});

test("only addresses of a home or office network are private", () => {
  for (const yes of ["10.1.2.3", "172.16.0.1", "172.31.9.9", "192.168.1.50"])
    assert.equal(isPrivateAddress(yes), true, yes);
  for (const no of [
    "172.32.0.1",
    "100.64.0.10",
    "127.0.0.1",
    "169.254.1.1",
    "192.169.0.1",
    "8.8.8.8",
    "10.0.0.256",
    "::1",
    "",
  ])
    assert.equal(isPrivateAddress(no), false, no);
});

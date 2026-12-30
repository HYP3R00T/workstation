import assert from "node:assert/strict";
import { test } from "vitest";
import {
  type Computer,
  checks,
  cookieFor,
  endedCookies,
  pinsOf,
  reach,
  withAddresses,
} from "./ways";

const HOME = "https://192.168.1.20:7443";
const AWAY = "https://desk.example.ts.net";
const PIN = "p".repeat(43);
const desk: Computer = {
  name: "desk",
  home: ["192.168.1.20:7443"],
  pin: PIN,
  away: AWAY,
};

/** A network where each address answers after so long, and what was asked in which order. */
function network(after: Record<string, number>) {
  const asked: string[] = [];
  const events: { at: number; run: () => void }[] = [];
  let now = 0;
  const later = <T>(ms: number, value: T) =>
    new Promise<T>((resolve) => {
      events.push({ at: now + ms, run: () => resolve(value) });
    });
  const run = async () => {
    for (let turn = 0; turn < 50; turn += 1) {
      await new Promise((resolve) => setImmediate(resolve));
      events.sort((a, b) => a.at - b.at);
      const next = events.shift();
      if (next === undefined) return;
      now = next.at;
      next.run();
    }
  };
  return {
    asked,
    run,
    answers: (origin: string) => {
      asked.push(origin);
      const ms = after[origin];
      return ms === undefined ? later(5000, false) : later(ms, true);
    },
    wait: (ms: number) => later(ms, undefined),
  };
}

async function reached(computer: Computer, after: Record<string, number>) {
  const net = network(after);
  const found = reach(computer, net.answers, net.wait);
  await net.run();
  return { found: await found, asked: net.asked };
}

test("at home the home network is taken, and Tailscale is not even asked", async () => {
  assert.deepEqual(await reached(desk, { [HOME]: 40, [AWAY]: 5 }), {
    found: HOME,
    asked: [HOME],
  });
});

test("away from home Tailscale is taken", async () => {
  assert.equal((await reached(desk, { [AWAY]: 60 })).found, AWAY);
});

test("a slow home network still counts when it answers first", async () => {
  assert.equal(
    (await reached(desk, { [HOME]: 1600, [AWAY]: 900 })).found,
    HOME,
  );
});

test("one that is only there by Tailscale does not wait", async () => {
  const net = network({ [AWAY]: 10 });
  const found = reach(
    { name: "desk", home: [], away: AWAY },
    net.answers,
    net.wait,
  );
  await new Promise((resolve) => setImmediate(resolve));
  assert.deepEqual(net.asked, [AWAY]);
  await net.run();
  assert.equal(await found, AWAY);
});

test("nothing is reached where nothing answers", async () => {
  assert.equal((await reached(desk, {})).found, undefined);
});

test("no address at home is asked without a pin", async () => {
  const { pin: _pin, ...without } = desk;
  assert.deepEqual((await reached(without, { [HOME]: 1, [AWAY]: 1 })).asked, [
    AWAY,
  ]);
  assert.deepEqual(pinsOf([without, undefined, desk]), {
    "192.168.1.20": PIN,
  });
});

test("what the computer says about itself is remembered", () => {
  const moved = withAddresses(desk, {
    name: "desk",
    home: ["192.168.1.33:7443", "8.8.8.8:7443"],
    pin: PIN,
  });
  assert.deepEqual(moved, {
    ...desk,
    home: ["192.168.1.33:7443", "192.168.1.20:7443"],
  });
  assert.deepEqual(withAddresses(desk, { name: "desk", home: [] }).home, []);
  // Another key: what was known of the old one is worth nothing.
  assert.deepEqual(
    withAddresses(desk, {
      name: "desk",
      home: ["192.168.1.33:7443"],
      pin: "q".repeat(43),
    }).home,
    ["192.168.1.33:7443"],
  );
});

test("a sign-in goes along to the other address", () => {
  const at = `workstation_session_0123456789ab_7443=secret; other=1`;
  assert.equal(
    cookieFor(at, HOME, AWAY),
    "workstation_session_0123456789ab_80=secret; HttpOnly; SameSite=Strict; Path=/; Max-Age=2592000; Secure",
  );
  assert.match(
    cookieFor("workstation_session=secret", "http://localhost:7431", HOME) ??
      "",
    /^workstation_session_7443=secret;.*Secure$/,
  );
  assert.equal(cookieFor("other=1", HOME, AWAY), undefined);
  assert.deepEqual(endedCookies(at), [
    "workstation_session_0123456789ab_7443=; Path=/; Max-Age=0",
  ]);
});

test("a VPN is named only where it can be in the way", () => {
  const titles = (computer: Computer, vpn: boolean) =>
    checks(computer, vpn).map(({ title }) => title);
  assert.ok(titles(desk, true).includes("A VPN is on"));
  assert.ok(!titles(desk, false).includes("A VPN is on"));
  assert.ok(
    !titles({ name: "desk", home: [], away: AWAY }, true).includes(
      "A VPN is on",
    ),
  );
});

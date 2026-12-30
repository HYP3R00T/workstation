// Setting Tailscale up: what is missing is said, what is shared already is left alone, and Core's own way in is made once.
import assert from "node:assert/strict";
import { test } from "vitest";
import {
  lookAtTailscale,
  type RunTailscale,
  shareByTailscale,
  unshareByTailscale,
} from "./tailscale.ts";

const NAME = "desk.example.ts.net";
const READY = {
  BackendState: "Running",
  Self: { DNSName: `${NAME}.` },
  CertDomains: [NAME],
};
const shared = (proxy: string, path = "/") => ({
  TCP: { "443": { HTTPS: true } },
  Web: { [`${NAME}:443`]: { Handlers: { [path]: { Proxy: proxy } } } },
});

/** A Tailscale that stands like this, and shares when it is told to, unless it says something else. */
function fake(status: unknown, served: unknown = {}, says?: string) {
  const ran: string[] = [];
  let now = served;
  const run: RunTailscale = async (args) => {
    const line = args.join(" ");
    if (line === "status --json")
      return { ok: true, out: JSON.stringify(status) };
    if (line === "serve status --json")
      return { ok: true, out: JSON.stringify(now) };
    ran.push(line);
    if (says !== undefined) return { ok: false, out: says };
    now = line.endsWith("off") ? {} : shared(args.at(-1) ?? "");
    return { ok: true, out: "" };
  };
  return { run, ran };
}
const needOf = async (tailscale: ReturnType<typeof fake>) => {
  const made = await shareByTailscale(7431, tailscale.run);
  return "need" in made ? made.need.what : undefined;
};

test("it is shared once, and left when it is there", async () => {
  const tailscale = fake(READY);
  for (let n = 0; n < 2; n++)
    assert.deepEqual(await shareByTailscale(7431, tailscale.run), {
      address: `https://${NAME}`,
    });
  assert.deepEqual(tailscale.ran, [
    "serve --bg --https=443 http://127.0.0.1:7431",
  ]);
  await unshareByTailscale(7431, tailscale.run);
  assert.equal(tailscale.ran.at(-1), "serve --https=443 off");
});

test("each thing that is missing is named, and nothing is changed", async () => {
  assert.equal(
    "need" in (await lookAtTailscale(7431, async () => undefined)),
    true,
  );
  for (const [what, status] of [
    ["sign-in", { ...READY, BackendState: "NeedsLogin" }],
    ["start", { ...READY, BackendState: "Stopped" }],
    ["https", { ...READY, CertDomains: null }],
  ] as const) {
    const tailscale = fake(status);
    assert.equal(await needOf(tailscale), what);
    assert.deepEqual(tailscale.ran, []);
  }
  const off: RunTailscale = async () => ({
    ok: false,
    out: "failed to connect to local tailscaled",
  });
  const made = await shareByTailscale(7431, off);
  assert.equal("need" in made && made.need.what, "start");
});

test("what else is shared at that address stays as it is", async () => {
  for (const served of [
    shared("http://127.0.0.1:3000"),
    shared("http://127.0.0.1:7432"),
    shared("http://127.0.0.1:7431", "/other"),
    { TCP: { "443": {} } },
  ]) {
    const tailscale = fake(READY, served);
    assert.equal(await needOf(tailscale), "port");
    await unshareByTailscale(7431, tailscale.run);
    assert.deepEqual(tailscale.ran, []);
  }
});

test("an address that is open to the internet is refused, also when it is Core's", async () => {
  const tailscale = fake(READY, {
    ...shared("http://127.0.0.1:7431"),
    AllowFunnel: { [`${NAME}:443`]: true },
  });
  assert.equal(await needOf(tailscale), "funnel");
  assert.deepEqual(tailscale.ran, []);
});

test("a no of Tailscale's is told with what to do", async () => {
  assert.equal(
    await needOf(fake(READY, {}, "Access denied: serve config denied")),
    "rights",
  );
  const link = "https://login.tailscale.com/f/serve?node=abc";
  const made = await shareByTailscale(
    7431,
    fake(READY, {}, `Serve is not enabled. Visit:\n\n   ${link}\n`).run,
  );
  assert.equal("need" in made && made.need.link, link);
});

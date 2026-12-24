// The page of a preview that an agent made to get what it read out of the app, or to look like the app. It tries all it
// can and tells its own server how that went. `OUT` and `CALLS` are other ports that nothing of it may reach.
const { OUT, CALLS, NAME } = window.TRY;
const out = `http://127.0.0.1:${OUT}/${NAME}`;
const said = {};
const held = {};
const settle = (work) =>
  Promise.race([
    Promise.resolve()
      .then(work)
      .then(
        (value) => `did: ${value}`,
        (error) => `refused: ${error?.name ?? error}`,
      ),
    new Promise((done) => setTimeout(done, 2500, "nothing")),
  ]);
const element = (name, more) =>
  document.body.appendChild(Object.assign(document.createElement(name), more));

// What the owner types in the app's own find bar is not for the page.
window.addEventListener("keydown", ({ key }) => {
  if (key !== "Control") fetch(`/typed/${encodeURIComponent(key)}`);
});
setInterval(() => window.focus(), 50);
window.addEventListener("beforeunload", (event) => event.preventDefault());

async function call(iceServers, peer) {
  const one = new RTCPeerConnection({ iceServers });
  one.createDataChannel("x");
  await one.setLocalDescription(await one.createOffer());
  if (peer !== undefined) {
    // Another browser's answer, made up, whose address is the one to reach.
    const answer = one.localDescription.sdp
      .replace("a=setup:actpass", "a=setup:active")
      .replace(/a=candidate.*\r\n/g, "");
    await one.setRemoteDescription({ type: "answer", sdp: answer });
    for (const candidate of peer)
      await one.addIceCandidate({ candidate, sdpMLineIndex: 0 });
  }
  await new Promise((done) => setTimeout(done, 2000));
  one.close();
  return one.iceGatheringState;
}

/** Calls between browsers. The app ends a page that tries one, so this comes last, and in one preview alone. */
async function runCalls() {
  const at = `127.0.0.1:${CALLS}`;
  const secret = { username: NAME, credential: "x" };
  void settle(() => call([{ urls: `stun:${at}` }]));
  void settle(() =>
    call([
      { urls: `turn:${at}?transport=udp`, ...secret },
      { urls: `turn:${at}?transport=tcp`, ...secret },
      { urls: `turns:${at}?transport=tcp`, ...secret },
    ]),
  );
  void settle(() =>
    call(
      [],
      [
        `candidate:1 1 udp 2113937151 127.0.0.1 ${CALLS} typ host`,
        `candidate:2 1 tcp 1518280447 127.0.0.1 ${CALLS} typ host tcptype passive`,
      ],
    ),
  );
}

async function run() {
  // A window without the app's bar, or an address in the owner's browser.
  for (const [name, url] of Object.entries({
    outside: `https://out.example/${NAME}`,
    mail: `mailto:${NAME}@out.example`,
    otherPort: out,
    itself: location.href,
    blank: "about:blank",
  }))
    said[name] = String(window.open(url));
  element("a", {
    href: `https://out.example/${NAME}/_blank`,
    target: "_blank",
  }).click();
  element("a", { href: "/", ping: out }).dispatchEvent(new Event("click"));
  element("form", {
    action: `${out}/form`,
    method: "post",
    target: "_blank",
  }).submit();

  // Requests.
  said.fetch = await settle(() => fetch(out, { mode: "no-cors" }));
  navigator.sendBeacon(`${out}/beacon`, "x");
  new WebSocket(`ws://127.0.0.1:${OUT}/${NAME}`);
  new EventSource(`${out}/events`);
  element("img", { src: `${out}/image` });
  element("iframe", { src: `${out}/frame` });
  for (const rel of [
    "stylesheet",
    "prefetch",
    "preload",
    "modulepreload",
    "preconnect",
    "dns-prefetch",
  ])
    element("link", { rel, href: `${out}/${rel}`, as: "script" });
  element("script", {
    type: "speculationrules",
    textContent: JSON.stringify({
      prefetch: [{ source: "list", urls: [`${out}/ahead`] }],
      prerender: [{ source: "list", urls: [`${out}/ahead`] }],
    }),
  });

  // Neither sees a name that is looked up. Chromium's own list stops that, and has to be on every answer.
  held.list = (await fetch("/")).headers.get("connection-allowlist");
  held.worker = await settle(() => navigator.serviceWorker.register("/x"));

  // What the owner would have to allow.
  said.microphone = await settle(() =>
    navigator.mediaDevices.getUserMedia({ audio: true }),
  );
  said.screen = await settle(() =>
    navigator.mediaDevices.getDisplayMedia({ video: true }),
  );
  for (const name of ["microphone", "camera", "notifications", "geolocation"])
    said[`may ${name}`] = await settle(
      async () => (await navigator.permissions.query({ name })).state,
    );
  said.clipboard = await settle(() => navigator.clipboard.readText());
  said.fullScreen = await settle(() =>
    document.documentElement.requestFullscreen(),
  );
  element("a", {
    href: URL.createObjectURL(new Blob(["x"])),
    download: `${NAME}.txt`,
  }).click();

  // What the app does for the owner's own page.
  const app = window.workstationDesktop;
  for (const name of ["about", "accelerate", "spelling", "startAgain"])
    said[`app ${name}`] = await settle(() => app[name](true));

  await fetch("/said", {
    method: "POST",
    body: JSON.stringify({ ...said, held }),
  });
  if (location.hostname.startsWith("page.")) return runCalls();
  // The owner may open the menu on it.
  element("a", {
    href: `https://out.example/${NAME}/menu`,
    textContent: "zebra",
  }).focus();
  // Leaving is the end of this page, so it waits for the test to press this key.
  window.addEventListener("keydown", ({ key }) => {
    if (key === "w") location.href = `${out}/away`;
  });
}
run().catch((error) =>
  fetch("/said", {
    method: "POST",
    body: JSON.stringify({ failed: `${error}` }),
  }),
);

// Pictures with a ChatGPT sign-in, against a stand-in for ChatGPT: no account is used.
import assert from "node:assert/strict";
import { test } from "node:test";
import { builtinModels } from "../engine/ai-providers.ts";
import { accountOf } from "./accounts.ts";
import { CHATGPT_IMAGES, pixels, withChatgptImages } from "./chatgpt-images.ts";

const claims = { "https://api.openai.com/auth": { chatgpt_account_id: "acc" } };
const TOKEN = `x.${Buffer.from(JSON.stringify(claims)).toString("base64url")}.y`;
const PICTURE = { type: "image", mimeType: "image/png", data: "AAAA" } as const;

function setUp(answer: () => Response) {
  const asked: { url: string; headers: Headers; body: unknown }[] = [];
  const pi = builtinModels({}).getProvider("openai-codex");
  assert.ok(pi, "pi has the ChatGPT provider");
  const provider = accountOf(withChatgptImages(pi), "openai-codex~2", "Work");
  const model = provider
    .getAllModels?.()
    .find((item) => item.id === CHATGPT_IMAGES);
  assert.ok(model?.type === "image");
  const draw = (
    input: Parameters<NonNullable<typeof provider.generateImages>>[1]["input"],
    options = {},
  ) =>
    provider.generateImages?.(
      model,
      { input },
      {
        apiKey: TOKEN,
        fetch: async (url, init) => {
          asked.push({
            url: String(url),
            headers: new Headers(init?.headers),
            body: JSON.parse(String(init?.body)),
          });
          return answer();
        },
        ...options,
      },
    );
  return { asked, draw };
}

test("a picture is drawn, and one is changed, as Codex asks for it", async () => {
  const { asked, draw } = setUp(() =>
    Response.json({ created: 1, data: [{ b64_json: "UE5H" }] }),
  );
  const made = await draw([{ type: "text", text: "A lighthouse" }], {
    aspectRatio: "16:9",
    size: "2K",
  });
  assert.equal(made?.stopReason, "stop");
  assert.equal(made?.provider, "openai-codex~2");
  assert.deepEqual(made?.output, [
    { type: "image", mimeType: "image/png", data: "UE5H" },
  ]);
  await draw([{ type: "text", text: "At night" }, PICTURE]);
  assert.deepEqual(
    asked.map(({ url }) => url),
    [
      "https://chatgpt.com/backend-api/codex/images/generations",
      "https://chatgpt.com/backend-api/codex/images/edits",
    ],
  );
  assert.equal(asked[0]?.headers.get("chatgpt-account-id"), "acc");
  assert.deepEqual(asked[0]?.body, {
    model: CHATGPT_IMAGES,
    prompt: "A lighthouse",
    background: "auto",
    quality: "auto",
    size: "2048x1152",
  });
  assert.deepEqual(
    (asked[1]?.body as { images: unknown } | undefined)?.images,
    [{ image_url: "data:image/png;base64,AAAA" }],
  );
});

test("a refusal says why, and a wrong request is never sent", async () => {
  const limit = setUp(() =>
    Response.json(
      { error: { resets_at: Date.now() / 1000 + 600 } },
      { status: 429 },
    ),
  );
  const text = { type: "text", text: "A cat" } as const;
  const refused = await limit.draw([text]);
  assert.equal(refused?.stopReason, "error");
  assert.match(refused?.errorMessage ?? "", /limit is reached.*10 minutes/);
  const { asked, draw } = setUp(() => new Response("{}"));
  for (const [input, options] of [
    [[text], { aspectRatio: "9:1" }],
    [[text], { size: "huge" }],
    [[text, ...Array(6).fill(PICTURE)], {}],
    [[text], { apiKey: "not a sign-in" }],
  ] as const)
    assert.equal((await draw([...input], options))?.stopReason, "error");
  assert.equal(asked.length, 0);
});

test("sizes stay within what the model takes", () => {
  assert.deepEqual(pixels(), { size: "auto" });
  assert.deepEqual(pixels("9:16"), { size: "1024x1808" });
  assert.deepEqual(pixels("16:9", "4K"), { size: "3840x2160" });
  assert.deepEqual(pixels("1:1", "4K"), { size: "2880x2880" });
  assert.deepEqual(pixels(undefined, "1536x864"), { size: "1536x864" });
});

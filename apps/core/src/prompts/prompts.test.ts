import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  FinalPrompt,
  PromptList,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, assistantText, signIn, until } from "../testing/helpers.ts";
import { hashText, PromptTexts, promptInfos } from "./registry.ts";

describe("named texts", () => {
  test("variables are filled in, and unknown ones stay as written", () => {
    const texts = new PromptTexts();
    assert.equal(
      texts.text("reminder.delivery", { text: "water the plants" }),
      "Reminder you set earlier: water the plants",
    );
    texts.overrides = {
      "reminder.delivery": { text: "Ping: {text} {other}", base: "x" },
    };
    assert.equal(
      texts.text("reminder.delivery", { text: "{nested}" }),
      "Ping: {nested} {other}",
    );
  });

  test("an override over an older default says the default changed", () => {
    const fresh = promptInfos({
      "title.prompt": {
        text: "Mine",
        base: hashText(
          "Name this conversation from its first message. Answer with only the title: at most 8 words, no quotes, no full stop, in the message's language.",
        ),
      },
    }).find((item) => item.id === "title.prompt");
    assert.equal(fresh?.changed, true);
    assert.equal(fresh?.defaultChanged, false);
    const stale = promptInfos({
      "title.prompt": { text: "Mine", base: hashText("an older default") },
    }).find((item) => item.id === "title.prompt");
    assert.equal(stale?.defaultChanged, true);
    assert.equal(stale?.text, "Mine");
  });
});

describe("named texts in Core", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let conversation: ConversationInfo;
  const request = async <T>(method: string, path: string, body?: unknown) => {
    const response = await fetch(`${core.url}${path}`, {
      method,
      headers: {
        cookie,
        origin: core.url,
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: (await response.json()) as T };
  };
  const ask = async (text: string) => {
    const before = (await allItems(core.url, cookie, 50, conversation.id))
      .length;
    await request("POST", `/api/conversations/${conversation.id}/messages`, {
      clientId: randomUUID(),
      text,
    });
    return until(
      async () => {
        const items = await allItems(core.url, cookie, 50, conversation.id);
        const last = items.at(-1);
        return items.length > before + 1 && last?.kind === "assistant"
          ? assistantText(last)
          : undefined;
      },
      20_000,
      "an answer",
    );
  };

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "workstation-prompts-"));
    const home = join(base, "home");
    await mkdir(join(home, ".agents/skills/humanizer"), { recursive: true });
    await writeFile(
      join(home, ".agents/skills/humanizer/SKILL.md"),
      "---\nname: humanizer\ndescription: Natural prose.\n---\nBody\n",
    );
    core = await startCore({
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      log: silentLogger,
      picker: null,
      userHome: home,
    });
    cookie = await signIn(core.url, core.home.token);
    conversation = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        title: "Prompts",
      })
    ).body;
  });

  after(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("an override reaches the model, and Reset goes back", async () => {
    const changed = await request<PromptList>("PUT", "/api/prompts", {
      prompts: { "skills.preface": "OWN SKILLS PREFACE" },
    });
    const info = changed.body.prompts.find(
      (item) => item.id === "skills.preface",
    );
    assert.equal(info?.changed, true);
    assert.equal(info?.defaultChanged, false);
    assert.match(await ask("show the system prompt"), /OWN SKILLS PREFACE/);

    const final = await request<FinalPrompt>(
      "GET",
      `/api/conversations/${conversation.id}/prompt`,
    );
    const skills = final.body.sections.find((item) => item.key === "skills");
    assert.match(skills?.text ?? "", /OWN SKILLS PREFACE/);
    assert.ok(final.body.tools.includes("load_skill"));

    const reset = await request<PromptList>("PUT", "/api/prompts", {
      prompts: { "skills.preface": null },
    });
    assert.equal(
      reset.body.prompts.find((item) => item.id === "skills.preface")?.changed,
      false,
    );
    assert.match(
      await ask("show the system prompt again"),
      /Skills are folders of instructions/,
    );
  });

  test("an unknown text is refused", async () => {
    const refused = await request("PUT", "/api/prompts", {
      prompts: { nothing: "x" },
    });
    assert.equal(refused.status, 404);
  });
});

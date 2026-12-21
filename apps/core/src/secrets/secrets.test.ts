// Secrets: kept encrypted, written but never read back over HTTP, set in the shell by name, masked in what the
// model reads, and named in the agent's instructions.
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, test } from "node:test";
import type {
  ConversationInfo,
  Item,
  Project,
  SecretInfo,
  Workspace,
} from "@workstation/protocol";
import { type RunningCore, startCore } from "../core.ts";
import { silentLogger } from "../logging/logger.ts";
import { allItems, signIn, until } from "../testing/helpers.ts";
import { maskSecrets, SecretStore } from "./store.ts";

const VALUE = "ghp_s3cr3t-Value-0123456789";

test("a project's own secret wins over the machine's of the same name, only in that project", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-secrets-"));
  try {
    const store = await SecretStore.open(
      join(base, "secrets.json"),
      join(base, "secrets.key"),
    );
    await store.set("API_KEY", "machine-value");
    await store.set("SHARED", "shared-value");
    await store.set("API_KEY", "project-value", "p1");
    assert.deepEqual(store.values(), {
      API_KEY: "machine-value",
      SHARED: "shared-value",
    });
    assert.deepEqual(store.values("p1"), {
      API_KEY: "project-value",
      SHARED: "shared-value",
    });
    assert.deepEqual(store.values("p2").API_KEY, "machine-value");
    assert.deepEqual(
      store.list("p1").map((item) => [item.name, item.project]),
      [["API_KEY", "p1"]],
    );
    assert.deepEqual(
      store.list().map((item) => item.name),
      ["API_KEY", "SHARED"],
    );
    // Masking covers every scope's values.
    assert.equal(
      maskSecrets(
        "a project-value b machine-value",
        store.allValues(),
      ).includes("value"),
      false,
    );
    await store.removeProject("p1");
    assert.deepEqual(store.list("p1"), []);
    assert.equal(store.values("p1").API_KEY, "machine-value");
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("the store keeps values encrypted, renames and removes them", async () => {
  const base = await mkdtemp(join(tmpdir(), "ws-secrets-"));
  try {
    const path = join(base, "secrets.json");
    const store = await SecretStore.open(path, join(base, "secrets.key"));
    await store.set("GITHUB_TOKEN", VALUE);
    await assert.rejects(store.set("lower", "x"), /UPPER_CASE/);
    assert.doesNotMatch(await readFile(path, "utf8"), /s3cr3t/);
    const again = await SecretStore.open(path, join(base, "secrets.key"));
    assert.deepEqual(again.values(), { GITHUB_TOKEN: VALUE });
    await again.rename("GITHUB_TOKEN", "GH_TOKEN");
    assert.deepEqual(again.names(), ["GH_TOKEN"]);
    await again.remove("GH_TOKEN");
    assert.deepEqual(again.list(), []);
  } finally {
    await rm(base, { recursive: true, force: true });
  }
});

test("masking replaces each value with its name, longest first", () => {
  assert.equal(
    maskSecrets("a=abcdef b=abcd c=ab", {
      LONG: "abcdef",
      SHORT: "abcd",
      TINY: "ab",
    }),
    "a=[secret LONG] b=[secret SHORT] c=ab",
  );
});

describe("secrets in a running Core", () => {
  let base: string;
  let core: RunningCore;
  let cookie: string;
  let folder: string;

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

  before(async () => {
    base = await mkdtemp(join(tmpdir(), "ws-secrets-core-"));
    folder = join(base, "site");
    await mkdir(folder, { recursive: true });
    await writeFile(join(folder, "leak.txt"), `token: ${VALUE}\n`);
    core = await startCore({
      scripted: true,
      home: join(base, "data"),
      port: 0,
      stubTokensPerSecond: 0,
      stubToolLineDelayMs: 0,
      log: silentLogger,
      picker: null,
      userHome: join(base, "home"),
    });
    cookie = await signIn(core.url, core.home.token);
  });

  after(async () => {
    await core.close();
    await rm(base, { recursive: true, force: true });
  });

  test("a secret is set by name, used in bash, masked in results and never sent back", async () => {
    const saved = await request<SecretInfo>(
      "PUT",
      "/api/secrets/GITHUB_TOKEN",
      {
        value: VALUE,
      },
    );
    assert.equal(saved.status, 200);
    const listed = await request<{ secrets: SecretInfo[] }>(
      "GET",
      "/api/secrets",
    );
    assert.deepEqual(
      listed.body.secrets.map((item) => item.name),
      ["GITHUB_TOKEN"],
    );
    assert.doesNotMatch(JSON.stringify(listed.body), /s3cr3t/);

    const project = (
      await request<Project>("POST", "/api/projects", {
        name: "Site",
        folders: [folder],
      })
    ).body;
    await request("PUT", `/api/projects/${project.id}/tools`, {
      tools: { read: true, bash: true },
    });
    const workspace = (await request<Workspace>("GET", "/api/workspace")).body;
    const section = workspace.sections.find(
      (item) => item.projectId === project.id,
    );
    const id = (
      await request<ConversationInfo>("POST", "/api/conversations", {
        sectionId: section?.id,
      })
    ).body.id;
    const setup = await request("GET", `/api/conversations/${id}/setup`);
    assert.match(JSON.stringify(setup.body), /\$GITHUB_TOKEN/);

    const result = async (name: string, count: number) =>
      until(
        async () => {
          const found = (await allItems(core.url, cookie, 100, id)).filter(
            (item): item is Extract<Item, { kind: "toolResult" }> =>
              item.kind === "toolResult" && item.name === name,
          );
          return found.length >= count ? found.at(-1)?.output.text : undefined;
        },
        30_000,
        `the ${name} result`,
      );
    const send = (text: string) =>
      request("POST", `/api/conversations/${id}/messages`, {
        clientId: randomUUID(),
        text,
      });
    await send("read the file leak.txt");
    const read = await result("read", 1);
    assert.match(read, /\[secret GITHUB_TOKEN\]/);
    assert.doesNotMatch(read, /s3cr3t/);

    await send(
      // biome-ignore lint/suspicious/noTemplateCurlyInString: a shell's parameter length, not a template
      'run the command: printf "len=%s %s" "${#GITHUB_TOKEN}" "$GITHUB_TOKEN"',
    );
    const ran = await result("bash", 1);
    assert.match(
      ran,
      new RegExp(`len=${VALUE.length} \\[secret GITHUB_TOKEN\\]`),
    );
    assert.doesNotMatch(ran, /s3cr3t/);
  });
});

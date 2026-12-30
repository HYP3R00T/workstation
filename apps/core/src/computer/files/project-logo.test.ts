import assert from "node:assert/strict";
import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, test } from "vitest";
import { projectLogo } from "./project-logo.ts";

let root = "";
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ws-logo-"));
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const put = (path: string, content: string) => {
  mkdirSync(dirname(join(root, path)), { recursive: true });
  writeFileSync(join(root, path), content);
};
const found = async (folder = "shop") => {
  const logo = await projectLogo(join(root, folder));
  return logo === undefined
    ? undefined
    : Buffer.from(logo.split(",")[1] ?? "", "base64").toString();
};

test("a favicon comes before a logo, and the project's own before a package's", async () => {
  put("shop/packages/web/public/favicon.svg", "package");
  assert.equal(await found(), "package");
  put("shop/public/logo.svg", "logo");
  assert.equal(await found(), "logo");
  put("shop/public/favicon.ico", "favicon");
  assert.equal(await found(), "favicon");
  assert.match(
    (await projectLogo(join(root, "shop"))) ?? "",
    /^data:image\/x-icon;base64,/,
  );
});

test("a link, an empty file and a big one are passed over", async () => {
  put("private/logo.svg", "private");
  put("shop/favicon.svg", "");
  put("shop/icon.svg", "x".repeat(64 * 1024 + 1));
  symlinkSync(join(root, "private/logo.svg"), join(root, "shop/logo.svg"));
  symlinkSync(join(root, "private"), join(root, "shop/public"));
  assert.equal(await found(), undefined);
  put("shop/logo.png", "own");
  assert.equal(await found(), "own");
});

test("a folder without one, or that is gone, has none", async () => {
  put("shop/readme.md", "Shop");
  assert.equal(await found(), undefined);
  assert.equal(await found("gone"), undefined);
});

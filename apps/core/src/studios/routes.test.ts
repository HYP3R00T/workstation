import assert from "node:assert/strict";
import { test } from "node:test";
import { Routes } from "./routes.ts";

test("a route is found by its path, the plainest first", () => {
  const routes = new Routes();
  const named = (name: string) => () => name;
  routes.add("GET", "/items/new", named("new"));
  routes.add("GET", "items/:id", named("one"));
  routes.add("GET", "/files/*", named("files"));
  routes.add("PATCH", "/items/:id", named("change"));
  const find = (method: string, path: string) => {
    const found = routes.find(method, path);
    return found && [found.handler({} as never), found.params];
  };
  assert.deepEqual(find("GET", "/items/new"), ["new", {}]);
  assert.deepEqual(find("GET", "/items/a%20b"), ["one", { id: "a b" }]);
  assert.deepEqual(find("PATCH", "/items/3"), ["change", { id: "3" }]);
  assert.deepEqual(find("GET", "/files/a/b.txt"), [
    "files",
    { "*": "a/b.txt" },
  ]);
  assert.equal(find("GET", "/items/3/more"), undefined);
  assert.equal(find("DELETE", "/items/3"), undefined);
  assert.equal(find("GET", "/items/%"), undefined);
});

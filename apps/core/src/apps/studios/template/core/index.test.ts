// What an agent and the screens can do, through the same doors they use.
import assert from "node:assert/strict";
import { test } from "node:test";
import activate from "./index.ts";
import { testStudio } from "./testing.ts";

test("what an agent adds is on the screen, and what is done there is kept", async () => {
  const studio = await testStudio(activate);
  assert.deepEqual(await studio.ask("GET", "/items"), []);
  assert.match(
    String(await studio.call("add_item", { text: "Milk" })),
    /now has 1/,
  );
  await studio.ask("POST", "/done", { id: 1, done: true });
  assert.deepEqual(await studio.ask("GET", "/items"), [
    { id: 1, text: "Milk", done: true },
  ]);
});

test("an agent reads the list and ticks what is on it", async () => {
  const studio = await testStudio(activate);
  const read = async () =>
    (await studio.call("list_items")) as { text: string };
  assert.equal((await read()).text, "The list is empty.");
  await studio.call("add_item", { text: "Milk" });
  await studio.call("tick_item", { id: 1, done: true });
  assert.equal((await read()).text, "1. Milk (ticked)");
});

test("what cannot be done says why, and changes nothing", async () => {
  const studio = await testStudio(activate);
  await assert.rejects(
    studio.call("add_item", { text: " " }),
    /Write something/,
  );
  await assert.rejects(
    studio.ask("POST", "/done", { id: 7, done: true }),
    /no item 7/,
  );
  await assert.rejects(
    studio.call("tick_item", { id: 7, done: true }),
    /no item 7/,
  );
  assert.deepEqual(await studio.ask("GET", "/items"), []);
});

test("a model can tell what each tool is for and what it takes", async () => {
  const { tools } = await testStudio(activate);
  for (const { name, description, parameters } of tools.values()) {
    assert.match(name, /^[a-z][a-z0-9_]*$/);
    assert.ok(description.length > 20, `${name} says too little of itself`);
    for (const [key, value] of Object.entries(parameters.properties ?? {}))
      assert.ok(
        (value as { description?: string }).description,
        `${name}: ${key} has no description`,
      );
  }
});

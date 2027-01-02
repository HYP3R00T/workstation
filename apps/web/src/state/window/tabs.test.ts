// Tabs kept by an earlier version, as this one reads them.
import { expect, test } from "vitest";
import { readTabs } from "./tabs.ts";

const kept = (tabs: unknown[], on: string) =>
  readTabs(JSON.stringify({ tabs, on, spaces: {} }));

test("a tab of the old Usage page is one of Activity", () => {
  const read = kept(
    [
      { id: "t1", page: "home" },
      { id: "t2", page: "usage" },
    ],
    "t2",
  );
  expect(read?.tabs).toEqual([
    { id: "t1", page: "home" },
    { id: "t2", page: "activity" },
  ]);
  expect(read?.on).toBe("t2");
});

test("with Activity open too, its own tab stays and is in front", () => {
  const read = kept(
    [
      { id: "t1", page: "activity" },
      { id: "t2", page: "usage" },
    ],
    "t2",
  );
  expect(read?.tabs).toEqual([{ id: "t1", page: "activity" }]);
  expect(read?.on).toBe("t1");
});

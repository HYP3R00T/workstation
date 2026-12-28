import assert from "node:assert/strict";
import { test } from "vitest";
import type { StudioView } from "./runtime.ts";
import { trailsWith } from "./trail.ts";

const view = (studio: string, screen: string): StudioView => ({
  studio,
  screen,
  params: {},
});

/** Trails whose moves come back as the app's do: a screen that opens is the one that shows. */
function app() {
  const went: string[] = [];
  const trails = trailsWith(
    (to) => {
      went.push(to.screen);
      trails.show(to);
    },
    (_studio, inner) => went.push(`#${inner}`),
  );
  return { trails, went };
}

test("back and forward belong to the app until something is pressed in the studio", () => {
  const { trails, went } = app();
  assert.equal(trails.go(-1), false);
  trails.show(view("video", "list"));
  assert.equal(trails.go(-1), false);
  trails.use("video");
  assert.equal(trails.go(-1), true, "its first page: it stays");
  assert.deepEqual(went, []);
});

test("in a studio they go through its pages only", () => {
  const { trails, went } = app();
  trails.show(view("video", "list"));
  trails.show(view("video", "cut"));
  trails.moved("video", 1);
  for (const by of [-1, -1, -1, 1, 1, 1]) assert.equal(trails.go(by), true);
  assert.deepEqual(went, ["#0", "list", "cut", "#1"]);
});

test("a new page after going back takes the place of those ahead", () => {
  const { trails, went } = app();
  trails.show(view("video", "list"));
  trails.show(view("video", "cut"));
  trails.go(-1);
  trails.show(view("video", "export"));
  trails.go(1);
  trails.go(-1);
  assert.deepEqual(went, ["list", "list"]);
});

test("each studio keeps its own way, and is used again only after a press in it", () => {
  const { trails, went } = app();
  trails.show(view("video", "list"));
  trails.show(view("video", "cut"));
  trails.show(view("music", "songs"));
  assert.equal(trails.go(-1), false);
  trails.use("video");
  assert.equal(trails.go(-1), false, "video is not on screen");
  trails.show(undefined);
  trails.show(view("video", "cut"));
  assert.equal(trails.go(-1), false);
  trails.use("video");
  trails.go(-1);
  assert.deepEqual(went, ["list"]);
});

test("a page that opened anew has only its screens to go back to", () => {
  const { trails, went } = app();
  trails.show(view("video", "list"));
  trails.moved("video", 1);
  trails.show(view("video", "cut"));
  trails.moved("video", 2);
  trails.renew("video");
  trails.go(-1);
  trails.go(-1);
  trails.go(1);
  assert.deepEqual(went, ["list", "cut"]);
});

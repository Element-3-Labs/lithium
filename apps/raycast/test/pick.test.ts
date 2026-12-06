import assert from "node:assert/strict";
import { test } from "node:test";
import { pickApp, type Pickable } from "../src/pick.ts";

const app = (id: number, device: string, platform: string, playing?: boolean, mine = true): Pickable => ({
  id,
  device,
  mine,
  report: { platform, playing: playing === undefined ? null : { paused: !playing } },
});

test("the chosen app wins while it's open", () => {
  const apps = [app(1, "TV", "tv", true), app(2, "Office", "desktop")];
  assert.equal(pickApp(apps, 2, "office")?.id, 2);
  assert.equal(pickApp(apps, 9, "office")?.id, 1);
});

test("then the one playing, then this Mac's desktop app", () => {
  assert.equal(pickApp([app(1, "Office", "desktop"), app(2, "TV", "tv", true)], undefined, "x")?.id, 2);
  assert.equal(pickApp([app(1, "TV", "tv", false), app(2, "Other Mac", "desktop"), app(3, "Olivier’s MacBook", "desktop")], undefined, "oliviers-macbook.local")?.id, 3);
  assert.equal(pickApp([app(1, "TV", "tv"), app(2, "Other Mac", "desktop")], undefined, "x")?.id, 2);
  assert.equal(pickApp([app(1, "Phone", "browser")], undefined, "x")?.id, 1);
});

test("the person's own apps before others'", () => {
  assert.equal(pickApp([app(1, "Kid TV", "tv", true, false), app(2, "Phone", "browser")], undefined, "x")?.id, 2);
});

test("no app, nothing", () => {
  assert.equal(pickApp([], undefined, "x"), undefined);
});

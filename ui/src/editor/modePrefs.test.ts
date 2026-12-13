import test from "node:test";
import assert from "node:assert/strict";
import { isVisibleIn, normalizeMode } from "./modePrefs.ts";

test("normalizeMode maps current and legacy mode names", () => {
  assert.equal(normalizeMode("presentation"), "presentation");
  assert.equal(normalizeMode("easy"), "presentation");
  assert.equal(normalizeMode("frontend"), "frontend");
  assert.equal(normalizeMode("advanced"), "frontend");
  assert.equal(normalizeMode("unknown"), null);
  assert.equal(normalizeMode(null), null);
});

test("isVisibleIn hides frontend-only units in presentation mode", () => {
  assert.equal(isVisibleIn("presentation", undefined), true);
  assert.equal(isVisibleIn("presentation", "frontend"), false);
  assert.equal(isVisibleIn("frontend", undefined), true);
  assert.equal(isVisibleIn("frontend", "frontend"), true);
});

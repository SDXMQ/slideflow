import test from "node:test";
import assert from "node:assert/strict";
import { fitStage } from "./fit.ts";

test("fitStage fits wide and tall containers while preserving padding", () => {
  const wide = fitStage(1000, 600, 1920, 1080, 40);
  assert.equal(wide.scale, (1000 - 80) / 1920);
  assert.equal(wide.offsetX, 40);
  assert.ok(Math.abs(wide.offsetY - (600 - 1080 * wide.scale) / 2) < 1e-9);

  const tall = fitStage(1920, 600, 1920, 1080, 30);
  assert.equal(tall.scale, (600 - 60) / 1080);
  assert.equal(tall.offsetY, 30);
});

test("fitStage clamps negative available space to zero scale", () => {
  const tiny = fitStage(20, 20, 1920, 1080, 40);
  assert.equal(tiny.scale, 0);
  assert.equal(tiny.offsetX, 10);
  assert.equal(tiny.offsetY, 10);
});

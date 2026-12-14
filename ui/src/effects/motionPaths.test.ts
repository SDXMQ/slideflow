import assert from "node:assert/strict";
import test from "node:test";
import { MOTION_PATH_PRESETS, reverseMotionPath, simplifyFreehandPath } from "./motionPaths.ts";

test("MOTION_PATH_PRESETS start at [0,0] and loop presets return to origin", () => {
  assert.equal(MOTION_PATH_PRESETS.length, 7);
  for (const p of MOTION_PATH_PRESETS) {
    assert.deepEqual(p.points[0], [0, 0], p.id);
    assert.ok(p.points.length >= 2, p.id);
    if (p.loop) {
      const end = p.points[p.points.length - 1];
      assert.deepEqual(end, [0, 0], `${p.id} should close loop`);
    }
  }
});

test("reverseMotionPath re-anchors inverted path at [0, 0] and preserves net displacement sign flip", () => {
  const rev = reverseMotionPath([
    [0, 0],
    [100, -40],
    [300, 60],
  ]);
  assert.deepEqual(rev, [
    [0, 0],
    [-200, -100],
    [-300, -60],
  ]);
  assert.deepEqual(reverseMotionPath([[10, 20]]), [[0, 0]]);
});

test("simplifyFreehandPath reduces dense strokes while preserving endpoints", () => {
  const dense: [number, number][] = Array.from({ length: 40 }, (_, i) => [i * 2, 0]);
  const simple = simplifyFreehandPath(dense, 15);
  assert.deepEqual(simple[0], [0, 0]);
  assert.deepEqual(simple[simple.length - 1], [78, 0]);
  assert.ok(simple.length < dense.length / 2);
});

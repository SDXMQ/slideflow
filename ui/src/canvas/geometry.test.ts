import test from "node:test";
import assert from "node:assert/strict";
import { boundsOf, resizeFrame, rotate, roundFrame, snapBox } from "./geometry.ts";

test("rotate rotates 90 degrees clockwise in screen coordinates", () => {
  const p = rotate(10, 0, 90);
  assert.ok(Math.abs(p.x) < 1e-9);
  assert.ok(Math.abs(p.y - 10) < 1e-9);
});

test("resizeFrame supports rotated inverse mapping, aspect lock, and center resize", () => {
  const start = { x: 100, y: 100, w: 200, h: 100, rotation: 90 };
  // 90도 회전 상태에서 화면 아래쪽(+dy=40)으로 오른쪽 핸들(dx=1, dy=0)을 끌면 로컬 너비가 40 늘어난다
  const resized = roundFrame(resizeFrame(start, { dx: 1, dy: 0 }, 0, 40, false, false));
  assert.equal(resized.w, 240);
  assert.equal(resized.h, 100);
  assert.equal(resized.rotation, 90);

  // 비율 고정: 너비 2배 → 높이 2배
  const locked = roundFrame(resizeFrame({ x: 0, y: 0, w: 200, h: 100, rotation: 0 }, { dx: 1, dy: 0 }, 200, 0, true, false));
  assert.equal(locked.w, 400);
  assert.equal(locked.h, 200);

  // 중심 기준 크기 조절: 중심 좌표 유지
  const centered = roundFrame(resizeFrame({ x: 100, y: 100, w: 200, h: 100, rotation: 0 }, { dx: 1, dy: 0 }, 20, 0, false, true));
  assert.equal(centered.x + centered.w / 2, 200);
  assert.equal(centered.w, 240);
});

test("boundsOf and snapBox compute rotated bounding box and snap deltas", () => {
  const b = boundsOf([{ x: 0, y: 0, w: 100, h: 40, rotation: 90 }]);
  assert.ok(Math.abs(b.w - 40) < 1e-6);
  assert.ok(Math.abs(b.h - 100) < 1e-6);

  const snap = snapBox({ x: 97, y: 48, w: 100, h: 50 }, [100, 500], [50], 6);
  assert.equal(snap.dx, 3);
  assert.equal(snap.dy, 2);
  assert.deepEqual(snap.guides, { v: [100], h: [50] });
});

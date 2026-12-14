import assert from "node:assert/strict";
import test from "node:test";
import { DEFAULT_RULER, normalizeAngleDeg, projectOntoRulerEdge, rulerEdgeSnap, type RulerState } from "./ruler.ts";

test("normalizeAngleDeg wraps negative and >360 angles into [0, 360)", () => {
  assert.equal(normalizeAngleDeg(0), 0);
  assert.equal(normalizeAngleDeg(360), 0);
  assert.equal(normalizeAngleDeg(-45), 315);
  assert.equal(normalizeAngleDeg(765), 45);
});

test("rulerEdgeSnap detects top and bottom edges at 0, 45, and 90 degrees", () => {
  const r0: RulerState = { ...DEFAULT_RULER, visible: true, x: 500, y: 400, angleDeg: 0, length: 600, width: 80 };
  const topHit = rulerEdgeSnap([520, 354], r0, 12);
  assert.ok(topHit);
  assert.equal(topHit.edge, -1);
  assert.deepEqual(topHit.snapped, [520, 360]);

  const botHit = rulerEdgeSnap([520, 444], r0, 12);
  assert.ok(botHit);
  assert.equal(botHit.edge, 1);
  assert.deepEqual(botHit.snapped, [520, 440]);

  // 길이 바깥쪽은 스냅되지 않음
  assert.equal(rulerEdgeSnap([900, 360], r0, 12), null);
  assert.equal(rulerEdgeSnap([520, 395], r0, 12), null);

  // 90도 회전: x 축 방향 가장자리 (±40px)
  const r90: RulerState = { ...r0, angleDeg: 90 };
  const hit90 = rulerEdgeSnap([544, 420], r90, 12);
  assert.ok(hit90);
  assert.equal(hit90.edge, -1);
  assert.ok(Math.abs(hit90.snapped[0] - 540) < 1e-6);
  assert.ok(Math.abs(hit90.snapped[1] - 420) < 1e-6);

  // 45도 대각선 투영은 가장자리 방향(단위벡터 (cos45, sin45))을 따라 직선 이동
  const r45: RulerState = { ...r0, angleDeg: 45 };
  const p1 = projectOntoRulerEdge([500, 400], r45, 1);
  const p2 = projectOntoRulerEdge([600, 500], r45, 1);
  const angle = Math.atan2(p2[1] - p1[1], p2[0] - p1[0]) * (180 / Math.PI);
  assert.ok(Math.abs(angle - 45) < 1e-4);
});

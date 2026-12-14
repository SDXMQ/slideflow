import { test } from "node:test";
import assert from "node:assert/strict";
import { frameSchedule, planSlide } from "./videoPlan.ts";

test("슬라이드 시간표: 전환 → 자동 단계 → 클릭 단계 → 머무름", () => {
  const p = planSlide([500, 800], true, 400, 3000, 1000);
  assert.deepEqual(p.stepsAt, [400, 1900]);
  assert.deepEqual(p.active, [
    [0, 400],
    [400, 900],
    [1900, 2700],
  ]);
  assert.equal(p.end, 5700);
});

test("클릭 단계만 있으면 첫 단계도 간격 뒤, 반복 효과는 끝까지 움직임", () => {
  const p = planSlide([300], false, 0, 2000, 1000, 0);
  assert.deepEqual(p.stepsAt, [1000]);
  assert.equal(p.end, 3300);
  assert.deepEqual(p.active.at(-1), [1000, 3300]);
});

test("애니메이션 없는 슬라이드는 한 장", () => {
  const p = planSlide([], false, 0, 5000, 1000);
  assert.deepEqual(frameSchedule(p.end, 30, p.active), [{ t: 0, dur: 5000 }]);
});

test("움직이는 구간만 fps 마다, 멈추면 앞 프레임을 늘림", () => {
  const f = frameSchedule(1000, 10, [[200, 400]]);
  // 0 (첫 장, 200 까지) · 200 · 300 · 400 (끝 직후 한 장, 끝까지)
  assert.deepEqual(
    f.map((x) => x.t),
    [0, 200, 300, 400],
  );
  assert.equal(Math.round(f[0].dur), 200);
  assert.equal(Math.round(f[3].dur), 600);
  assert.equal(Math.round(f.reduce((a, x) => a + x.dur, 0)), 1000);
});

import assert from "node:assert/strict";
import test from "node:test";
import { formatPt, parsePtInput, ptToPx, pxToPt, stepSizePx } from "./fontUnits.ts";

test("1920×1080 슬라이드에서 1pt = 2px", () => {
  assert.equal(ptToPx(32), 64);
  assert.equal(pxToPt(72), 36);
  assert.equal(ptToPx(32, 1080), 64);
  assert.equal(ptToPx(10.5), 21);
});

test("슬라이드 높이가 다르면 비율을 따른다", () => {
  assert.equal(ptToPx(18, 540), 18);
  assert.equal(pxToPt(64, 2160), 16);
});

test("크기 칸 표시와 입력", () => {
  assert.equal(formatPt(64), "32");
  assert.equal(formatPt(21), "10.5");
  assert.equal(formatPt(undefined), "16");
  assert.equal(parsePtInput("32"), 64);
  assert.equal(parsePtInput(" 24pt "), 48);
  assert.equal(parsePtInput("abc"), null);
  assert.equal(parsePtInput("0"), null);
  assert.equal(parsePtInput("9999"), 800);
});

test("크게/작게는 pt 목록을 따라 움직인다", () => {
  assert.equal(stepSizePx(64, 1), 72); // 32pt → 36pt
  assert.equal(stepSizePx(64, -1), 56); // 32pt → 28pt
  assert.equal(stepSizePx(70, 1), 72); // 35pt → 36pt
  assert.equal(stepSizePx(288, 1), 312); // 144pt → 156pt
  assert.equal(stepSizePx(16, -1), 14); // 8pt → 7pt
});

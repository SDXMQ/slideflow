import { test } from "node:test";
import assert from "node:assert/strict";
import { addBookmark, clampTrim, fmtTime, newBookmarkId, parseTime } from "./media.ts";

test("시간 표시와 읽기", () => {
  assert.equal(fmtTime(83450), "1:23.45");
  assert.equal(fmtTime(0), "0:00.00");
  assert.equal(parseTime("1:23.45"), 83450);
  assert.equal(parseTime("2.5"), 2500);
  assert.equal(parseTime(" 0:07 "), 7000);
  assert.equal(parseTime("abc"), null);
  assert.equal(parseTime("1:2:3"), null);
});

test("책갈피 추가는 시각 순, 겹치는 시각은 무시, id 는 겹치지 않음", () => {
  let marks = addBookmark([], 5000);
  marks = addBookmark(marks, 2000);
  assert.deepEqual(
    marks.map((b) => [b.id, b.timeMs]),
    [
      ["b2", 2000],
      ["b1", 5000],
    ],
  );
  assert.equal(addBookmark(marks, 2020), marks);
  assert.equal(newBookmarkId([{ id: "b2", name: "", timeMs: 0 }]), "b3");
});

test("트리밍은 파일 길이 안으로, 기본값은 저장하지 않음", () => {
  assert.deepEqual(clampTrim(0, 10000, 10000), { trimStartMs: undefined, trimEndMs: undefined });
  assert.deepEqual(clampTrim(1500, 9000, 10000), { trimStartMs: 1500, trimEndMs: 9000 });
  assert.deepEqual(clampTrim(-5, 20000, 10000), { trimStartMs: undefined, trimEndMs: undefined });
  // 끝이 시작보다 앞이면 최소 0.1초 구간
  assert.deepEqual(clampTrim(5000, 1000, 10000), { trimStartMs: 5000, trimEndMs: 5100 });
});

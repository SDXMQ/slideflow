import assert from "node:assert/strict";
import test from "node:test";
import type { Presentation } from "../model.ts";
import { collectMemos, makeReply, removeReply, stepMemo } from "./memoNav.ts";

function sampleDoc(): Presentation {
  const baseTr = { kind: "none" as const, durationMs: 300, easing: "ease" as const, direction: "from-right" as const, sound: "none" as const, advanceOnClick: true };
  return {
    meta: { title: "t", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 10 },
    theme: { colors: ["#111"], fonts: { heading: { family: "Pretendard", fallback: [] }, body: { family: "Pretendard", fallback: [] } }, background: { type: "solid", color: "#fff" } },
    assets: [],
    show: { loopUntilEsc: false },
    slides: [
      { id: "s1", transition: baseTr, notes: "", elements: [], memos: [{ id: "m1", text: "첫 메모" }, { id: "m2", text: "둘째", resolved: true }] },
      { id: "s2", transition: baseTr, notes: "", elements: [] },
      { id: "s3", transition: baseTr, notes: "", elements: [], memos: [{ id: "m3", text: "셋째" }] },
    ],
  };
}

test("collectMemos 필터링 및 순번 수집", () => {
  const doc = sampleDoc();
  assert.deepEqual(
    collectMemos(doc, true).map((m) => m.memoId),
    ["m1", "m2", "m3"],
  );
  assert.deepEqual(
    collectMemos(doc, false).map((m) => m.memoId),
    ["m1", "m3"],
  );
});

test("stepMemo 앞뒤 순환 탐색", () => {
  const refs = collectMemos(sampleDoc(), true);
  assert.equal(stepMemo(refs, "s1", "m1", 1)?.memoId, "m2");
  assert.equal(stepMemo(refs, "s1", "m1", -1)?.memoId, "m3");
  assert.equal(stepMemo(refs, "s3", "m3", 1)?.memoId, "m1");
  assert.equal(stepMemo([], "s1", null, 1), null);
});

test("makeReply 및 removeReply 동작", () => {
  const r = makeReply("  답글입니다  ", " 홍길동 ", "2026-12-14T00:00:00.000Z");
  assert.ok(/^r[a-z0-9]+$/.test(r.id));
  assert.equal(r.text, "답글입니다");
  assert.equal(r.author, "홍길동");
  const updated = removeReply({ id: "m1", text: "본문", replies: [r] }, r.id);
  assert.equal(updated.replies?.length, 0);
});

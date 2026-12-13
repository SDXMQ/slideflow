import assert from "node:assert/strict";
import test from "node:test";
import { emptySlide, type CustomShow, type Presentation } from "../model.ts";
import { deleteCustomShow, duplicateCustomShow, normalizeShowSettings, resolveShowSlides, upsertCustomShow } from "./showConfig.ts";

function makeDoc(count: number, hiddenIdx: number[] = []): Presentation {
  const slides = Array.from({ length: count }, (_, i) => ({
    ...emptySlide(),
    id: `s${i + 1}`,
    hidden: hiddenIdx.includes(i),
  }));
  return {
    meta: { title: "테스트", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 0 },
    theme: {
      name: "",
      colors: ["#111827", "#2563eb"],
      fonts: { heading: { family: "Pretendard", fallback: ["sans-serif"] }, body: { family: "Pretendard", fallback: ["sans-serif"] } },
      background: { type: "solid", color: "#ffffff" },
    },
    assets: [],
    slides,
    show: { loopUntilEsc: false },
  };
}

test("resolveShowSlides respects activeCustomShow, slide range, and hidden slides", () => {
  const doc = makeDoc(5, [1]);
  assert.deepEqual(
    resolveShowSlides(doc).map((s) => s.id),
    ["s1", "s3", "s4", "s5"],
  );

  doc.show = { loopUntilEsc: false, slideFrom: 2, slideTo: 4 };
  assert.deepEqual(
    resolveShowSlides(doc).map((s) => s.id),
    ["s3", "s4"],
  );

  doc.show = {
    loopUntilEsc: false,
    activeCustomShow: "c1",
    customShows: [{ id: "c1", name: "요약", slideIds: ["s5", "s2", "s1"] }],
  };
  assert.deepEqual(
    resolveShowSlides(doc).map((s) => s.id),
    ["s5", "s2", "s1"],
  );
  assert.deepEqual(
    resolveShowSlides(makeDoc(3), "missing").map((s) => s.id),
    ["s1", "s2", "s3"],
  );
});

test("normalizeShowSettings clamps slide range and enforces kiosk loop", () => {
  const s = normalizeShowSettings({ loopUntilEsc: false }, { kind: "kiosk", slideFrom: 4, slideTo: 2 }, 5);
  assert.equal(s.kind, "kiosk");
  assert.equal(s.loopUntilEsc, true);
  assert.equal(s.slideFrom, 4);
  assert.equal(s.slideTo, 4);

  const clamped = normalizeShowSettings(s, { kind: "speaker", slideFrom: 0, slideTo: 99, withoutAnimation: false }, 3);
  assert.equal(clamped.kind, undefined);
  assert.equal(clamped.slideFrom, 1);
  assert.equal(clamped.slideTo, 3);
});

test("upsert, duplicate, and deleteCustomShow manage show lists cleanly", () => {
  let list: CustomShow[] = upsertCustomShow([], { id: "", name: "핵심 발표", slideIds: ["s1", "s3"] });
  assert.equal(list[0].id, "cs-1");
  list = upsertCustomShow(list, { id: "cs-1", name: "수정됨", slideIds: ["s3", "s1"] });
  assert.equal(list.length, 1);
  assert.equal(list[0].name, "수정됨");

  list = duplicateCustomShow(list, "cs-1");
  assert.equal(list.length, 2);
  assert.equal(list[1].id, "cs-2");
  assert.equal(list[1].name, "수정됨 (복사)");

  list = deleteCustomShow(list, "cs-1");
  assert.deepEqual(list.map((x) => x.id), ["cs-2"]);
});

import assert from "node:assert/strict";
import test from "node:test";
import type { MediaOptions } from "../model.ts";
import { addMediaBookmark, formatTimeMs, normalizeMediaPatch, parseTimeMs, removeMediaBookmark } from "./mediaTimeline.ts";

const base: MediaOptions = { autoplay: false, loop: false };

test("formatTimeMs and parseTimeMs round-trip mm:ss(.s) and seconds", () => {
  assert.equal(formatTimeMs(0), "00:00");
  assert.equal(formatTimeMs(2340), "00:02.3");
  assert.equal(formatTimeMs(65000), "01:05");
  assert.equal(parseTimeMs("01:05"), 65000);
  assert.equal(parseTimeMs("0:02.3"), 2300);
  assert.equal(parseTimeMs("12.5"), 12500);
  assert.equal(parseTimeMs("1:75"), null);
  assert.equal(parseTimeMs("-3"), null);
  assert.equal(parseTimeMs("abc"), null);
});

test("normalizeMediaPatch keeps start/autoplay, volume, and trim invariants", () => {
  const a = normalizeMediaPatch(base, { start: "auto", volume: 1.4, trimStartMs: 2000, trimEndMs: 5000 });
  assert.equal(a.autoplay, true);
  assert.equal(a.start, "auto");
  assert.equal(a.volume, 1);
  assert.equal(a.trimStartMs, 2000);
  assert.equal(a.trimEndMs, 5000);

  const b = normalizeMediaPatch(a, { start: "in-sequence", autoplay: undefined });
  assert.equal(b.autoplay, false);
  assert.equal(b.start, "in-sequence");

  const c = normalizeMediaPatch(a, { trimEndMs: 1000 });
  assert.equal(c.trimEndMs, undefined);

  const d = normalizeMediaPatch(base, { trimStartMs: 0, fadeInMs: 0, volume: -0.5 });
  assert.equal(d.trimStartMs, undefined);
  assert.equal(d.fadeInMs, undefined);
  assert.equal(d.volume, 0);
});

test("addMediaBookmark and removeMediaBookmark sort chronologically and generate unique ids", () => {
  let opt = addMediaBookmark(base, 4000, "후반");
  opt = addMediaBookmark(opt, 1200, "도입");
  assert.equal(opt.bookmarks?.length, 2);
  assert.deepEqual(
    opt.bookmarks?.map((b) => [b.id, b.label, b.timeMs]),
    [
      ["bm-2", "도입", 1200],
      ["bm-1", "후반", 4000],
    ],
  );
  opt = removeMediaBookmark(opt, "bm-2");
  assert.deepEqual(opt.bookmarks?.map((b) => b.id), ["bm-1"]);
  opt = addMediaBookmark(opt, 2500);
  assert.deepEqual(opt.bookmarks?.map((b) => b.id), ["bm-2", "bm-1"]);
});

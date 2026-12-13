import assert from "node:assert/strict";
import test from "node:test";
import { altTextStatus, buildImageAltContent, isFilenameLikeAlt } from "./altText.ts";

test("isFilenameLikeAlt distinguishes file/screenshot names from real descriptions", () => {
  assert.equal(isFilenameLikeAlt("chart.png"), true);
  assert.equal(isFilenameLikeAlt("휴가 사진.JPEG"), true);
  assert.equal(isFilenameLikeAlt("IMG_1234"), true);
  assert.equal(isFilenameLikeAlt("스크린샷 2026"), true);
  assert.equal(isFilenameLikeAlt("화면 캡처"), true);

  assert.equal(isFilenameLikeAlt(""), false);
  assert.equal(isFilenameLikeAlt("2026년 1분기 매출 추이 그래프"), false);
  assert.equal(isFilenameLikeAlt("제품 아키텍처 다이어그램"), false);
});

test("altTextStatus reports decorative, ok, filename, and empty states", () => {
  assert.equal(altTextStatus("", true), "decorative");
  assert.equal(altTextStatus("hero.png", true), "decorative");
  assert.equal(altTextStatus("   ", false), "empty");
  assert.equal(altTextStatus("hero.webp", false), "filename");
  assert.equal(altTextStatus("파란 배경의 노트북 사진", false), "ok");
});

test("buildImageAltContent trims alt text and preserves it across decorative toggles", () => {
  const base = { type: "image" as const, assetId: "a1", alt: "", decorative: false };
  const withAlt = buildImageAltContent(base, "  제품 소개 이미지  ", false);
  assert.equal(withAlt.alt, "제품 소개 이미지");
  assert.equal(withAlt.decorative, false);

  const asDeco = buildImageAltContent(withAlt, withAlt.alt, true);
  assert.equal(asDeco.alt, "제품 소개 이미지");
  assert.equal(asDeco.decorative, true);

  const restored = buildImageAltContent(asDeco, asDeco.alt, false);
  assert.equal(restored.alt, "제품 소개 이미지");
  assert.equal(restored.decorative, false);
});

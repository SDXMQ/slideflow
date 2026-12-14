import assert from "node:assert/strict";
import test from "node:test";
import { buildPhotoAlbumSlides, type AlbumOptions, type AlbumPhoto } from "./photoAlbum.ts";

const samplePhotos: AlbumPhoto[] = [
  { assetId: "a1", width: 1600, height: 900, caption: "봄 풍경" },
  { assetId: "a2", width: 900, height: 1600, caption: "세로 사진" },
  { assetId: "a3", width: 1200, height: 1200, caption: "정사각" },
  { assetId: "a4", width: 800, height: 600, caption: "" },
  { assetId: "a5", width: 1920, height: 1080, caption: "다섯째" },
];

const baseOpts: AlbumOptions = {
  title: "여행 기록",
  subtitle: "2026 가을",
  layout: "one",
  frameStyle: "rect",
  showCaptions: false,
  includeTitleSlide: true,
  slideWidth: 1920,
  slideHeight: 1080,
};

test("buildPhotoAlbumSlides returns empty array when no photos are given", () => {
  assert.deepEqual(buildPhotoAlbumSlides([], baseOpts), []);
});

test("buildPhotoAlbumSlides handles cover slide and all six layouts within bounds", () => {
  const cases: [AlbumOptions["layout"], number, boolean][] = [
    ["fit", 6, false],
    ["one", 6, true],
    ["two", 4, false],
    ["four", 3, true],
    ["oneWithTitle", 6, false],
    ["twoWithTitle", 4, true],
  ];

  for (const [layout, expectedSlides, includeTitleSlide] of cases) {
    const slides = buildPhotoAlbumSlides(samplePhotos, { ...baseOpts, layout, includeTitleSlide, showCaptions: true });
    assert.equal(slides.length, includeTitleSlide ? expectedSlides : expectedSlides - 1, layout);
    for (const s of slides) {
      assert.equal(s.id, "");
      for (const el of s.elements) {
        assert.equal(el.id, "");
        assert.ok(el.frame.x >= 0 && el.frame.y >= 0, `${layout}: negative origin`);
        assert.ok(el.frame.x + el.frame.w <= baseOpts.slideWidth + 1, `${layout}: overflows right`);
        assert.ok(el.frame.y + el.frame.h <= baseOpts.slideHeight + 1, `${layout}: overflows bottom`);
      }
    }
  }

  // fit 은 캡션을 꺼도 1장만 배치하고 비율 유지
  const fitSlides = buildPhotoAlbumSlides([samplePhotos[1]], { ...baseOpts, layout: "fit", includeTitleSlide: false, showCaptions: true });
  assert.equal(fitSlides[0].elements.length, 1);
  const img = fitSlides[0].elements[0];
  assert.ok(Math.abs(img.frame.w / img.frame.h - 900 / 1600) < 0.02);

  // oneWithTitle + showCaptions = 제목 1 + 사진 1 + 캡션 1
  const captioned = buildPhotoAlbumSlides([samplePhotos[0]], { ...baseOpts, layout: "oneWithTitle", includeTitleSlide: false, showCaptions: true });
  assert.equal(captioned[0].elements.length, 3);
  assert.equal(captioned[0].elements[1].content.type, "image");
  assert.equal(captioned[0].elements[2].content.type, "text");
});

test("buildPhotoAlbumSlides applies rounded, shadow, and border frame styles", () => {
  const rounded = buildPhotoAlbumSlides([samplePhotos[0]], { ...baseOpts, includeTitleSlide: false, frameStyle: "rounded" });
  assert.equal(rounded[0].elements[0].style.radius, 24);

  const shadow = buildPhotoAlbumSlides([samplePhotos[0]], { ...baseOpts, includeTitleSlide: false, frameStyle: "shadow" });
  assert.ok(shadow[0].elements[0].style.shadow);

  const border = buildPhotoAlbumSlides([samplePhotos[0]], { ...baseOpts, includeTitleSlide: false, frameStyle: "border" });
  assert.equal(border[0].elements[0].style.border?.width, 8);
  assert.ok(border[0].elements[0].style.shadow);
});

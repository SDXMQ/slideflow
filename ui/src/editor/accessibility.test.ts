import assert from "node:assert/strict";
import test from "node:test";
import { checkAccessibility, parseColor } from "./accessibility.ts";
import { defaultStyle, emptySlide, type Element, type Presentation } from "../model.ts";

function baseDoc(): Presentation {
  const slide = emptySlide();
  slide.id = "s1";
  slide.elements = [
    {
      id: "e1",
      frame: { x: 80, y: 60, w: 1200, h: 120, rotation: 0 },
      style: defaultStyle(),
      effects: [],
      animations: [],
      placeholder: { kind: "title", index: 0 },
      content: {
        type: "text",
        verticalAlign: "middle",
        paragraphs: [{ align: "left", runs: [{ text: "제품 로드맵", size: 64, bold: true, color: "#111827" }] }],
      },
    },
  ];
  return {
    meta: { title: "2027 로드맵", lang: "ko", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 10 },
    theme: {
      colors: ["#111827", "#2563eb", "#f59e0b", "#ffffff"],
      fonts: { heading: { family: "Pretendard", fallback: ["sans-serif"] }, body: { family: "Pretendard", fallback: ["sans-serif"] } },
      background: { type: "solid", color: "#ffffff" },
    },
    assets: [],
    slides: [slide],
    show: { loopUntilEsc: false },
  };
}

function makeEl(id: string, content: Element["content"]): Element {
  return { id, frame: { x: 100, y: 240, w: 600, h: 300, rotation: 0 }, style: defaultStyle(), effects: [], animations: [], content };
}

test("parseColor resolves design tokens, hsl, and named CSS colors", () => {
  const doc = baseDoc();
  doc.tokens = [{ name: "brand-ink", kind: "color", value: "hsl(220, 80%, 20%)" }];
  const hsl = parseColor("var(--brand-ink)", doc);
  assert.ok(hsl && hsl[2] > hsl[0]);
  assert.deepEqual(parseColor("white"), [255, 255, 255, 1]);
  assert.deepEqual(parseColor("hsl(0, 100%, 50%)"), [255, 0, 0, 1]);
});

test("accessible document passes with zero issues", () => {
  const doc = baseDoc();
  doc.slides[0].elements.push(makeEl("img1", { type: "image", assetId: "a1", alt: "매출 증가 곡선 그래프" }));
  assert.deepEqual(checkAccessibility(doc), []);
});

test("flags missing doc title, lang, filename alt, and exempts decorative images", () => {
  const doc = baseDoc();
  doc.meta.title = "제목 없는 프레젠테이션";
  doc.meta.lang = "";
  doc.slides[0].elements.push(
    makeEl("img1", { type: "image", assetId: "a1", alt: "스크린샷 2026-12-13.png" }),
    makeEl("img2", { type: "image", assetId: "a2", alt: "", decorative: true }),
  );
  const kinds = checkAccessibility(doc).map((i) => `${i.kind}:${i.elementId ?? ""}`);
  assert.ok(kinds.includes("docTitle:"));
  assert.ok(kinds.includes("docLang:"));
  assert.ok(kinds.includes("altText:img1"));
  assert.ok(!kinds.includes("altText:img2"));
});

test("checks token-based contrast, vague link text, table headers, small text, and semantic heading", () => {
  const doc = baseDoc();
  doc.tokens = [{ name: "faint", kind: "color", value: "#d1d5db" }];
  doc.slides[0].elements = [
    {
      id: "fake-title",
      frame: { x: 80, y: 60, w: 800, h: 100, rotation: 0 },
      style: defaultStyle(),
      effects: [],
      animations: [],
      content: {
        type: "text",
        verticalAlign: "top",
        paragraphs: [
          { align: "left", runs: [{ text: "임의 큰 제목", size: 48, color: "var(--faint)" }] },
          { align: "left", runs: [{ text: "여기를 클릭", size: 12, link: "https://example.com" }] },
        ],
      },
    },
    makeEl("tbl1", {
      type: "table",
      columns: [1, 1],
      rows: [
        { height: 1, cells: [{ text: "A", align: "left" }, { text: "B", align: "left" }] },
        { height: 1, cells: [{ text: "1", align: "left" }, { text: "2", align: "left" }] },
      ],
      headerRow: false,
      bandedRows: true,
      firstColumn: false,
      fontSize: 24,
    }),
    makeEl("ch1", {
      type: "chart",
      kind: "bar",
      title: "",
      categories: ["Q1"],
      series: [{ name: "S1", values: [10] }],
      legend: "bottom",
      dataLabels: false,
      gridlines: false,
      animate: false,
      fontSize: 20,
    }),
    {
      ...makeEl("btn1", { type: "shape", shape: "roundRect" }),
      interactions: [{ trigger: "click", action: { type: "nextSlide" } }],
    },
  ];
  const issues = checkAccessibility(doc);
  const kinds = new Set(issues.map((i) => i.kind));
  for (const want of ["semanticHeading", "contrast", "linkText", "smallText", "tableHeader", "chartTitle", "interactiveLabel"] as const) {
    assert.ok(kinds.has(want), `missing ${want} in ${[...kinds].join(",")}`);
  }
  const contrastIssue = issues.find((i) => i.kind === "contrast");
  assert.equal(contrastIssue?.suggestedColor, "#111827");
});

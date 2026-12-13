import test from "node:test";
import assert from "node:assert/strict";
import { defaultStyle, type Element, type Presentation, type Slide } from "../model.ts";
import { slidesToRender } from "./renderCache.ts";

function slide(id: string, elements: Element[] = [], hidden = false): Slide {
  return {
    id,
    transition: { kind: "none", durationMs: 500, easing: "ease-out", direction: "from-right", sound: "none", advanceOnClick: true },
    notes: "",
    elements,
    ...(hidden ? { hidden: true } : {}),
  };
}

function textEl(id: string, text: string): Element {
  return {
    id,
    frame: { x: 0, y: 0, w: 100, h: 50, rotation: 0 },
    style: defaultStyle(),
    effects: [],
    animations: [],
    content: { type: "text", verticalAlign: "top", paragraphs: [{ runs: [{ text }], align: "left" }] },
  };
}

function docOf(slides: Slide[], layouts: Slide[] = []): Presentation {
  return {
    meta: { title: "테스트", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 10 },
    theme: {
      colors: ["#000000"],
      fonts: { heading: { family: "sans-serif", fallback: [] }, body: { family: "sans-serif", fallback: [] } },
      background: { type: "solid", color: "#ffffff" },
    },
    assets: [],
    slides,
    layouts,
    show: { loopUntilEsc: false },
  };
}

test("slidesToRender renders all slides and layouts on initial load", () => {
  const doc = docOf([slide("s1"), slide("s2")], [slide("l0")]);
  assert.deepEqual(slidesToRender(null, doc, new Set()), ["s1", "s2", "l0"]);
});

test("slidesToRender renders only modified slide when single slide changes", () => {
  const prev = docOf([slide("s1", [textEl("e1", "hello")]), slide("s2", [textEl("e2", "world")])], [slide("l0")]);
  const next = docOf([slide("s1", [textEl("e1", "updated")]), slide("s2", [textEl("e2", "world")])], [slide("l0")]);
  assert.deepEqual(slidesToRender(prev, next, new Set(["s1", "s2", "l0"])), ["s1"]);
});

test("slidesToRender renders all slides when global theme or layouts change", () => {
  const prev = docOf([slide("s1"), slide("s2")], [slide("l0")]);
  const themeChanged = docOf([slide("s1"), slide("s2")], [slide("l0")]);
  themeChanged.theme.colors = ["#123456"];
  assert.deepEqual(slidesToRender(prev, themeChanged, new Set(["s1", "s2", "l0"])), ["s1", "s2", "l0"]);

  const layoutChanged = docOf([slide("s1"), slide("s2")], [slide("l0", [textEl("logo", "x")])]);
  assert.deepEqual(slidesToRender(prev, layoutChanged, new Set(["s1", "s2", "l0"])), ["s1", "s2", "l0"]);
});

test("slidesToRender includes slides containing zoom elements when another slide changes", () => {
  const zoomEl: Element = {
    ...textEl("z1", ""),
    content: { type: "zoom", slideId: "s2", section: false, returnToZoom: true },
  };
  const prev = docOf([slide("s1", [zoomEl]), slide("s2", [textEl("e2", "a")]), slide("s3")]);
  const next = docOf([slide("s1", [zoomEl]), slide("s2", [textEl("e2", "b")]), slide("s3")]);
  assert.deepEqual(slidesToRender(prev, next, new Set(["s1", "s2", "s3"])), ["s2", "s1"]);
});

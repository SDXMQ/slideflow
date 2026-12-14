import assert from "node:assert/strict";
import test from "node:test";
import { contextTabForType, resolveTabOnSelection, tabOnInsertOrActivate } from "./contextTab.ts";
import { defaultStyle, type Element } from "../model.ts";

function makeEl(id: string, content: Element["content"]): Element {
  return {
    id,
    frame: { x: 0, y: 0, w: 200, h: 100, rotation: 0 },
    style: defaultStyle(),
    effects: [],
    animations: [],
    content,
  };
}

const imgEl = makeEl("e-img", { type: "image", assetId: "a1", alt: "" });
const tblEl = makeEl("e-tbl", {
  type: "table",
  columns: [1],
  rows: [{ height: 1, cells: [{ text: "A", align: "left" }] }],
  headerRow: true,
  bandedRows: false,
  firstColumn: false,
  fontSize: 20,
});
const zoomEl = makeEl("e-zoom", { type: "zoom", slideId: "s2", returnToZoom: true });
const videoEl = makeEl("e-vid", { type: "video", assetId: "v1", media: { autoplay: false, loop: false } });
const audioEl = makeEl("e-aud", { type: "audio", assetId: "au1", media: { autoplay: false, loop: false } });
const textEl = makeEl("e-text", { type: "text", verticalAlign: "top", paragraphs: [{ align: "left", runs: [{ text: "hi" }] }] });
const shapeEl = makeEl("e-shape", { type: "shape", shape: "rect" });

test("tabOnInsertOrActivate maps inserted or activated elements to contextual or home tabs", () => {
  assert.equal(contextTabForType("image"), "picture");
  assert.equal(contextTabForType("table"), "table");
  assert.equal(contextTabForType("zoom"), "zoom");
  assert.equal(contextTabForType("video"), "media");
  assert.equal(contextTabForType("audio"), "media");
  assert.equal(contextTabForType("text"), null);

  assert.equal(tabOnInsertOrActivate("image"), "picture");
  assert.equal(tabOnInsertOrActivate("table"), "table");
  assert.equal(tabOnInsertOrActivate("zoom"), "zoom");
  assert.equal(tabOnInsertOrActivate("video"), "media");
  assert.equal(tabOnInsertOrActivate("audio"), "media");
  assert.equal(tabOnInsertOrActivate("text"), "home");
  assert.equal(tabOnInsertOrActivate("shape"), null);
  assert.equal(tabOnInsertOrActivate("chart"), null);
});

test("resolveTabOnSelection leaves contextual tabs on deselect, switch, text, or multi-select", () => {
  assert.equal(resolveTabOnSelection("picture", "normal", []), "home");
  assert.equal(resolveTabOnSelection("table", "normal", []), "home");
  assert.equal(resolveTabOnSelection("zoom", "normal", []), "home");

  assert.equal(resolveTabOnSelection("picture", "normal", [tblEl]), "table");
  assert.equal(resolveTabOnSelection("table", "normal", [zoomEl]), "zoom");
  assert.equal(resolveTabOnSelection("zoom", "normal", [videoEl]), "media");
  assert.equal(resolveTabOnSelection("media", "normal", [audioEl]), "media");
  assert.equal(resolveTabOnSelection("media", "normal", [imgEl]), "picture");
  assert.equal(resolveTabOnSelection("media", "normal", []), "home");

  assert.equal(resolveTabOnSelection("picture", "normal", [textEl]), "home");
  assert.equal(resolveTabOnSelection("table", "normal", [shapeEl]), "home");
  assert.equal(resolveTabOnSelection("picture", "normal", [imgEl, textEl]), "home");
  assert.equal(resolveTabOnSelection("picture", "normal", [imgEl]), "picture");
});

test("resolveTabOnSelection preserves general tabs and master view", () => {
  for (const tab of ["home", "animations", "design", "insert"]) {
    assert.equal(resolveTabOnSelection(tab, "normal", []), tab);
    assert.equal(resolveTabOnSelection(tab, "normal", [imgEl]), tab);
    assert.equal(resolveTabOnSelection(tab, "normal", [textEl]), tab);
  }
  assert.equal(resolveTabOnSelection("picture", "master", []), "picture");
  assert.equal(resolveTabOnSelection("picture", "master", [textEl]), "picture");
});

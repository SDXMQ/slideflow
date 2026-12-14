import assert from "node:assert/strict";
import test from "node:test";
import type { Command, Element, Slide, Theme } from "../model.ts";
import { buildDesignSuggestions } from "./suggestions.ts";

const THEME: Theme = {
  name: "여백",
  colors: ["#111827", "#2563eb", "#f97316", "#10b981"],
  fonts: { heading: { family: "Pretendard", fallback: [] }, body: { family: "Pretendard", fallback: [] } },
  background: { type: "solid", color: "#ffffff" },
};

const elText = (id: string, text: string): Element => ({
  id,
  frame: { x: 100, y: 100, w: 600, h: 120, rotation: 0 },
  style: { fill: { type: "none" }, radius: 0, opacity: 1, blur: 0, backdropBlur: 0 },
  effects: [],
  animations: [],
  content: { type: "text", verticalAlign: "top", paragraphs: [{ align: "left", runs: [{ text }] }] },
});

const elImg = (id: string): Element => ({
  id,
  frame: { x: 800, y: 200, w: 600, h: 400, rotation: 0 },
  style: { fill: { type: "none" }, radius: 0, opacity: 1, blur: 0, backdropBlur: 0 },
  effects: [],
  animations: [],
  content: { type: "image", assetId: "a1", alt: "사진" },
});

test("buildDesignSuggestions 요소 보존 및 비음수 좌표 생성", () => {
  const slide: Slide = {
    id: "s1",
    transition: { kind: "none", durationMs: 300, easing: "ease", direction: "from-right", sound: "none", advanceOnClick: true },
    notes: "",
    elements: [elText("e1", "제목"), elText("e2", "본문"), elImg("e3")],
  };
  const list = buildDesignSuggestions(slide, { width: 1920, height: 1080 }, THEME);
  assert.ok(list.length >= 5);
  for (const s of list) {
    const cmds = s.buildCommands(slide, { width: 1920, height: 1080 }, THEME);
    assert.ok(cmds.length > 0);
    assert.ok(cmds.every((c) => c.type !== "deleteElement"));
    const framesCmd = cmds.find((c): c is Extract<Command, { type: "setFrames" }> => c.type === "setFrames");
    assert.ok(framesCmd);
    for (const [, f] of framesCmd.frames) {
      assert.ok(f.x >= 0 && f.y >= 0 && f.w > 0 && f.h > 0);
    }
  }
});

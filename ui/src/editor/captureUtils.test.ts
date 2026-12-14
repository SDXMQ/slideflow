import assert from "node:assert/strict";
import test from "node:test";
import type { Element, Presentation } from "../model.ts";
import { buildNarrationClearCommands, computeSlideDurations, formatRecTime, isNarrationElement } from "./captureUtils.ts";

function makeAudio(id: string, name?: string, autoplay = false): Element {
  return {
    id,
    name,
    frame: { x: 20, y: 20, w: 60, h: 60, rotation: 0 },
    style: { fill: { type: "none" }, radius: 0, opacity: 1, blur: 0, backdropBlur: 0 },
    effects: [],
    animations: [],
    content: { type: "audio", assetId: "a1", media: { autoplay, loop: false } },
  };
}

function sampleDoc(): Presentation {
  const tr = { kind: "none" as const, durationMs: 300, easing: "ease" as const, direction: "from-right" as const, sound: "none" as const, advanceOnClick: true };
  return {
    meta: { title: "t", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 5 },
    theme: { colors: ["#111"], fonts: { heading: { family: "Pretendard", fallback: [] }, body: { family: "Pretendard", fallback: [] } }, background: { type: "solid", color: "#fff" } },
    assets: [],
    show: { loopUntilEsc: false },
    slides: [
      { id: "s1", transition: { ...tr, advanceAfterMs: 4200 }, notes: "", elements: [makeAudio("e1", "녹음 설명", true), makeAudio("e2", "배경 음악", false)] },
      { id: "s2", transition: { ...tr, advanceAfterMs: null }, notes: "", elements: [] },
    ],
  };
}

test("isNarrationElement 판별", () => {
  assert.equal(isNarrationElement(makeAudio("e1", "녹음 설명", false)), true);
  assert.equal(isNarrationElement(makeAudio("e2", "효과음", false)), false);
  assert.equal(isNarrationElement(makeAudio("e3", undefined, true)), true);
});

test("buildNarrationClearCommands 시간 및 내레이션 삭제 생성", () => {
  const doc = sampleDoc();
  const cmds = buildNarrationClearCommands(doc, ["s1", "s2"], { timings: true, narration: true });
  assert.equal(cmds.length, 2);
  assert.equal(cmds[0].type, "setSlideTransition");
  assert.equal(cmds[1].type, "deleteElement");
  assert.equal((cmds[1] as { elementId: string }).elementId, "e1");
});

test("computeSlideDurations 및 formatRecTime 계산", () => {
  const doc = sampleDoc();
  assert.deepEqual(computeSlideDurations(doc, ["s1", "s2"], 3), [4200, 3000]);
  assert.equal(formatRecTime(0), "00:00");
  assert.equal(formatRecTime(65_900), "01:05");
});

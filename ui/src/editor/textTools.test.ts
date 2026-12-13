import assert from "node:assert/strict";
import test from "node:test";
import { buildReplaceFontCommands, collectUsedFonts, textToDiagram } from "./textTools.ts";
import { defaultStyle, emptySlide, type Presentation, type TextContent } from "../model.ts";

function makeDoc(): Presentation {
  const s1 = {
    ...emptySlide(),
    id: "s1",
    elements: [
      {
        id: "e1",
        frame: { x: 0, y: 0, w: 400, h: 200, rotation: 0 },
        style: defaultStyle(),
        effects: [],
        animations: [],
        content: {
          type: "text" as const,
          verticalAlign: "top" as const,
          paragraphs: [
            { align: "left" as const, level: 0, runs: [{ text: "제목", font: "Pretendard" }, { text: "부제목", font: "Noto Sans KR" }] },
            { align: "left" as const, level: 2, runs: [{ text: "   " }] },
            { align: "left" as const, level: 9, runs: [{ text: "세부", font: "Pretendard" }] },
          ],
        },
      },
    ],
  };
  return {
    meta: { title: "테스트", schemaVersion: 2, size: { width: 1920, height: 1080 }, idCounter: 5 },
    theme: {
      colors: ["#111827", "#2563eb", "#f59e0b", "#ffffff"],
      fonts: {
        heading: { family: "Pretendard", cssUrl: "https://example.com/p.css", fallback: ["sans-serif"] },
        body: { family: "Nanum Gothic", fallback: ["sans-serif"] },
      },
      background: { type: "solid", color: "#ffffff" },
    },
    fonts: [{ family: "IBM Plex Sans KR", source: "web", cssUrl: "https://example.com/ibm.css", fallback: ["sans-serif"] }],
    assets: [],
    slides: [s1],
    show: { loopUntilEsc: false },
  };
}

test("textToDiagram extracts non-empty paragraphs with clamped levels or fallback", () => {
  const doc = makeDoc();
  const c = doc.slides[0].elements[0].content as { type: "text" } & TextContent;
  const diag = textToDiagram(c, "hierarchy", "#2563eb");
  assert.equal(diag.layout, "hierarchy");
  assert.equal(diag.color, "#2563eb");
  assert.deepEqual(diag.items, [
    { text: "제목부제목", level: 0 },
    { text: "세부", level: 6 },
  ]);

  const emptyDiag = textToDiagram({ paragraphs: [{ align: "left", runs: [{ text: "   " }] }], verticalAlign: "top" }, "process");
  assert.deepEqual(emptyDiag.items, [{ text: "항목 1", level: 0 }]);
});

test("collectUsedFonts gathers run and theme fonts deduplicated and sorted", () => {
  const doc = makeDoc();
  assert.deepEqual(collectUsedFonts(doc), ["Nanum Gothic", "Noto Sans KR", "Pretendard"]);
});

test("buildReplaceFontCommands updates matching runs and theme fonts cleanly", () => {
  const doc = makeDoc();
  const res = buildReplaceFontCommands(doc, "Pretendard", "IBM Plex Sans KR");
  assert.equal(res.runCount, 2);
  assert.equal(res.themeChanged, true);
  assert.equal(res.commands.length, 2);
  assert.equal(res.commands[0].type, "setTextContent");
  assert.equal(res.commands[1].type, "setTheme");

  const themeCmd = res.commands[1] as { type: "setTheme"; theme: Presentation["theme"] };
  assert.equal(themeCmd.theme.fonts.heading.family, "IBM Plex Sans KR");
  assert.equal(themeCmd.theme.fonts.heading.cssUrl, "https://example.com/ibm.css");
  assert.equal(themeCmd.theme.fonts.body.family, "Nanum Gothic");

  assert.deepEqual(buildReplaceFontCommands(doc, "Pretendard", "Pretendard"), { commands: [], runCount: 0, themeChanged: false });
});

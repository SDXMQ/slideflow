import assert from "node:assert/strict";
import test from "node:test";
import type { TextContent } from "../model.ts";
import { editorBaseStyle, fallbackRunOf } from "./richText.ts";

test("fallbackRunOf picks the first run with positive font size or falls back to the first run", () => {
  const withEmptyFirst: TextContent = {
    verticalAlign: "top",
    paragraphs: [
      { align: "left", runs: [{ text: "" }] },
      { align: "left", runs: [{ text: "본문", size: 40, bold: true, color: "#111827" }] },
    ],
  };
  assert.deepEqual(fallbackRunOf(withEmptyFirst), { text: "", size: 40, bold: true, color: "#111827" });

  const noSize: TextContent = {
    verticalAlign: "top",
    paragraphs: [{ align: "left", runs: [{ text: "기본", color: "#222222" }] }],
  };
  assert.deepEqual(fallbackRunOf(noSize), { text: "", color: "#222222" });
});

test("editorBaseStyle reflects uniform run styling and prioritizes activeSize", () => {
  const title: TextContent = {
    verticalAlign: "middle",
    paragraphs: [
      { align: "center", runs: [{ text: "제목을 입력하세요", size: 72, bold: true, font: "Pretendard", color: "#0f172a" }] },
    ],
  };
  assert.deepEqual(editorBaseStyle(title), {
    fontSize: "72px",
    fontWeight: 700,
    fontFamily: "Pretendard",
    color: "#0f172a",
  });
  assert.equal(editorBaseStyle(title, 96).fontSize, "96px");
});

test("editorBaseStyle does not leak non-shared styles across mixed-style runs", () => {
  const mixed: TextContent = {
    verticalAlign: "top",
    paragraphs: [
      { align: "left", runs: [{ text: "제목", size: 64, bold: true, color: "#2563eb" }] },
      { align: "left", runs: [{ text: "설명", size: 32, color: "#374151" }] },
    ],
  };
  assert.deepEqual(editorBaseStyle(mixed), { fontSize: "64px" });
  assert.deepEqual(editorBaseStyle(mixed, 32), { fontSize: "32px" });
});

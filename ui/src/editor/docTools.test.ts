import assert from "node:assert/strict";
import test from "node:test";
import type { Presentation } from "../model.ts";
import { buildCleanCommands, buildHandoutHtml, diffPresentations, hashPassword, inspectDocument } from "./docTools.ts";

function makeDoc(title = "문서"): Presentation {
  const tr = { kind: "none" as const, durationMs: 300, easing: "ease" as const, direction: "from-right" as const, sound: "none" as const, advanceOnClick: true };
  return {
    meta: {
      title,
      schemaVersion: 2,
      size: { width: 1920, height: 1080 },
      idCounter: 10,
      author: "홍길동",
      subject: "분기 보고",
      keywords: ["실적"],
    },
    theme: { colors: ["#111"], fonts: { heading: { family: "Pretendard", fallback: [] }, body: { family: "Pretendard", fallback: [] } }, background: { type: "solid", color: "#fff" } },
    assets: [],
    show: { loopUntilEsc: false },
    slides: [
      {
        id: "s1",
        transition: tr,
        notes: "첫 노트",
        hidden: true,
        memos: [{ id: "m1", text: "확인", author: "홍길동" }],
        elements: [{ id: "e1", frame: { x: 100, y: 100, w: 400, h: 100, rotation: 0 }, style: { fill: { type: "none" }, radius: 0, opacity: 1, blur: 0, backdropBlur: 0 }, effects: [], animations: [], content: { type: "text", verticalAlign: "top", paragraphs: [{ align: "left", runs: [{ text: "제목 <테스트>" }] }] } }],
      },
      {
        id: "s2",
        transition: tr,
        notes: "",
        elements: [],
      },
    ],
  };
}

test("inspectDocument 및 buildCleanCommands 동작", () => {
  const doc = makeDoc();
  const res = inspectDocument(doc);
  assert.equal(res.memoCount, 1);
  assert.deepEqual(res.notesSlides, ["s1"]);
  assert.deepEqual(res.hiddenSlides, ["s1"]);
  assert.ok(res.personalInfoFields.includes("작성자"));
  assert.ok(res.metadataFields.includes("주제"));

  const cmds = buildCleanCommands(doc, { memos: true, notes: true, hiddenSlides: true, properties: true });
  assert.ok(cmds.some((c) => c.type === "deleteMemo" && c.memoId === "m1"));
  assert.ok(cmds.some((c) => c.type === "setSlideNotes" && c.slideId === "s1"));
  assert.ok(cmds.some((c) => c.type === "deleteSlide" && c.slideId === "s1"));
  assert.ok(cmds.some((c) => c.type === "setMetaProperties"));
});

test("diffPresentations 슬라이드 변경 및 추가 감지", () => {
  const cur = makeDoc();
  const other = makeDoc();
  other.slides[0].notes = "수정된 노트";
  other.slides.push({ ...other.slides[1], id: "s3" });
  const diffs = diffPresentations(cur, other);
  assert.equal(diffs.find((d) => d.slideId === "s1")?.status, "modified");
  assert.equal(diffs.find((d) => d.slideId === "s2")?.status, "same");
  assert.equal(diffs.find((d) => d.slideId === "s3")?.status, "added");
});

test("buildHandoutHtml HTML 이스케이프 및 배치 포함", () => {
  const doc = makeDoc("<유인물>");
  const html = buildHandoutHtml(doc, { s1: "<p>s1</p>", s2: "<p>s2</p>" }, "", { layout: "notesRight", includeHidden: true });
  assert.ok(html.includes("&lt;유인물&gt;"));
  assert.ok(html.includes("ho-notesRight"));
  assert.ok(html.includes("첫 노트"));
});

test("hashPassword SHA-256 64자리 hex 생성", async () => {
  const h1 = await hashPassword("secret");
  const h2 = await hashPassword("secret");
  assert.equal(h1, h2);
  assert.equal(h1.length, 64);
});

import assert from "node:assert/strict";
import test from "node:test";
import type { TextContent } from "../model.ts";
import { lookupHanja, lookupSynonyms, replaceWordInText, translateBasic } from "./languageTools.ts";

test("lookupSynonyms 양방향 유의어 반환", () => {
  const hits = lookupSynonyms("목표");
  assert.ok(hits.includes("목적"));
  assert.ok(hits.includes("과제"));
  assert.ok(!hits.includes("목표"));
  assert.deepEqual(lookupSynonyms(""), []);
});

test("lookupHanja 한글 단어에 대한 한자 및 풀이 반환", () => {
  const hits = lookupHanja("혁신");
  assert.ok(hits.some((h) => h.hanja === "革新"));
  const partial = lookupHanja("계획");
  assert.equal(partial[0].hanja, "計劃");
});

test("translateBasic 한/영 양방향 기본 구문 및 어휘 치환", () => {
  const koToEn = translateBasic("핵심 요약 및 향후 계획", "ko-en");
  assert.ok(koToEn.text.includes("Executive Summary"));
  assert.ok(koToEn.text.includes("Next Steps"));
  assert.ok(koToEn.matched >= 2);

  const enToKo = translateBasic("Executive Summary and Roadmap", "en-ko");
  assert.ok(enToKo.text.includes("핵심 요약"));
  assert.ok(enToKo.text.includes("추진 일정"));
});

test("replaceWordInText 런 서식을 유지하며 단어 교체", () => {
  const tc: TextContent = {
    verticalAlign: "top",
    paragraphs: [
      {
        align: "left",
        runs: [
          { text: "핵심 목표 달성", bold: true, color: "#111827" },
          { text: "과 목표 공유", size: 24 },
        ],
      },
    ],
  };
  const { content, replaced } = replaceWordInText(tc, "목표", "과제");
  assert.equal(replaced, 2);
  assert.equal(content.paragraphs[0].runs[0].text, "핵심 과제 달성");
  assert.equal(content.paragraphs[0].runs[0].bold, true);
  assert.equal(content.paragraphs[0].runs[1].text, "과 과제 공유");
  assert.equal(content.paragraphs[0].runs[1].size, 24);
});

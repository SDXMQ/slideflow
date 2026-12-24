import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { CODE_LIBRARIES, CODE_TEMPLATES, MAX_CODE_BYTES, codeBytes, codeDocUrl } from "./codeTemplates.ts";

/** 코어 LIBRARIES 의 (id, version) 목록 */
function coreLibraries(): [string, string][] {
  const src = readFileSync(new URL("../../../crates/slideflow-core/src/export/code.rs", import.meta.url), "utf8");
  const out: [string, string][] = [];
  const re = /Library \{\s*id: "([^"]+)",[\s\S]*?version: "([^"]+)"/g;
  for (const m of src.matchAll(re)) out.push([m[1], m[2]]);
  return out;
}

test("라이브러리 목록이 코어와 같다 (id·버전·순서)", () => {
  const core = coreLibraries();
  assert.ok(core.length >= 8);
  assert.deepEqual(
    CODE_LIBRARIES.map((l) => [l.id, l.version]),
    core,
  );
});

test("템플릿은 아는 라이브러리만 쓰고 한도 안이다", () => {
  const ids = new Set(CODE_LIBRARIES.map((l) => l.id));
  const seen = new Set<string>();
  for (const t of CODE_TEMPLATES) {
    assert.ok(!seen.has(t.id), `템플릿 id 중복: ${t.id}`);
    seen.add(t.id);
    for (const lib of t.body.libraries ?? []) assert.ok(ids.has(lib), `${t.id}: ${lib}`);
    assert.ok(codeBytes(t.body) < MAX_CODE_BYTES);
    assert.ok((t.body.name ?? "").length <= 80);
    // 라이브러리를 쓰는 템플릿은 코드에서 그 이름을 실제로 부른다
    if (t.body.libraries?.includes("three")) assert.match(t.body.js, /from "three"/);
    if (t.body.libraries?.includes("matter")) assert.match(t.body.js, /\bMatter\b/);
    if (t.body.libraries?.includes("p5")) assert.match(t.body.js, /new p5\(/);
    if (t.body.libraries?.includes("gsap")) assert.match(t.body.js, /\bgsap\./);
  }
  assert.equal(CODE_TEMPLATES[0].id, "blank");
});

test("코드 블록 문서 URL: Windows 는 http://sf-code.localhost", () => {
  assert.equal(codeDocUrl("el_1", true), "http://sf-code.localhost/el_1");
  assert.equal(codeDocUrl("el_1", false), "sf-code://localhost/el_1");
  assert.equal(codeDocUrl("a b", true, 42), "http://sf-code.localhost/a%20b?v=42");
});

test("크기는 UTF-8 바이트로 센다", () => {
  assert.equal(codeBytes({ html: "가", css: "a", js: "" }), 4);
});

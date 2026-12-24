import { hasBackend } from "../ipc.ts";
import type { CodeContent, Id } from "../model.ts";
import { insertElement, newElement } from "./actions.ts";
import { CODE_TEMPLATES, codeDocUrl } from "./codeTemplates.ts";
import { centered } from "./insert.ts";
import { findElement, openObjectPane, setContent } from "./objects.ts";

/**
 * 코드 블록 넣기·고치기. 편집 캔버스에는 자리 표시만 보이고, 코드는 슬라이드 쇼·내보낸 HTML·코드 블록 창
 * 미리 보기에서 sandbox iframe 으로 돈다 (런타임 syncCode, src-tauri serve_code).
 */

const isWindows = () => typeof navigator !== "undefined" && /Windows/i.test(navigator.userAgent);

/** 앱에서 코드 블록 iframe 이 불러올 문서 URL (브라우저 개발 모드면 null: 런타임이 srcdoc 을 쓴다) */
export function codeUrl(elementId: Id, bust?: number): string | null {
  return hasBackend ? codeDocUrl(elementId, isWindows(), bust) : null;
}

/** 템플릿으로 코드 블록을 넣고 코드 블록 창을 연다 */
export async function insertCodeBlock(templateId = "blank") {
  const t = CODE_TEMPLATES.find((x) => x.id === templateId) ?? CODE_TEMPLATES[0];
  const content: CodeContent = { ...t.body, libraries: [...(t.body.libraries ?? [])] };
  const id = await insertElement(newElement({ type: "code", ...content }, centered(1200, 675)));
  if (id) openObjectPane("code");
  return id;
}

/** 코드 블록 내용을 고친다 (Undo 1단계) */
export async function setCode(elementId: Id, patch: Partial<CodeContent>) {
  const el = findElement(elementId);
  if (!el || el.content.type !== "code") return false;
  const next = { ...el.content, ...patch };
  if (next.libraries && next.libraries.length === 0) delete next.libraries;
  if (next.name === "") delete next.name;
  await setContent(elementId, next);
  return true;
}

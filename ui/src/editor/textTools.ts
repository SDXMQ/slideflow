import { clone, type Command, type DiagramContent, type DiagramLayout, type Presentation, type Slide, type TextContent } from "../model.ts";

/**
 * 텍스트 상자 ↔ 다이어그램 변환 및 문서 전체 글꼴 일괄 바꾸기 순수 헬퍼.
 * Node 단위 테스트 대상이므로 store.ts / ipc.ts 를 import 하지 않는다.
 */

const DIAGRAM_MAX_ITEMS = 80;
const DIAGRAM_MAX_LEVEL = 6;

/** 텍스트 상자의 문단을 다이어그램 항목으로 추출한다 */
export function textToDiagram(content: TextContent, layout: DiagramLayout, color?: string): DiagramContent {
  const items: { text: string; level: number }[] = [];
  for (const p of content.paragraphs) {
    const text = p.runs.map((r) => r.text).join("").trim();
    if (!text) continue;
    items.push({ text, level: Math.max(0, Math.min(DIAGRAM_MAX_LEVEL, p.level ?? 0)) });
    if (items.length >= DIAGRAM_MAX_ITEMS) break;
  }
  if (!items.length) items.push({ text: "항목 1", level: 0 });
  return {
    layout,
    items,
    palette: "accent",
    ...(color ? { color } : {}),
  };
}

/** 문서(슬라이드·레이아웃·테마)에서 실제로 사용 중인 글꼴 이름 목록을 정렬해 돌려준다 */
export function collectUsedFonts(doc: Presentation | null | undefined): string[] {
  if (!doc) return [];
  const used = new Set<string>();
  const add = (name: string | undefined | null) => {
    const t = name?.trim();
    if (t) used.add(t);
  };
  add(doc.theme.fonts.heading.family);
  add(doc.theme.fonts.body.family);
  const scanSlide = (sl: Slide) => {
    for (const el of sl.elements) {
      if (el.content.type !== "text") continue;
      for (const p of el.content.paragraphs) {
        for (const r of p.runs) add(r.font);
      }
    }
  };
  doc.slides.forEach(scanSlide);
  doc.layouts?.forEach(scanSlide);
  return [...used].sort((a, b) => a.localeCompare(b, "ko"));
}

/** 문서 전체에서 fromFont 를 toFont 로 일괄 변경하는 커맨드 목록 생성 */
export function buildReplaceFontCommands(
  doc: Presentation | null | undefined,
  fromFont: string,
  toFont: string,
): { commands: Command[]; runCount: number; themeChanged: boolean } {
  const from = fromFont.trim();
  const to = toFont.trim();
  if (!doc || !from || !to || from === to) return { commands: [], runCount: 0, themeChanged: false };

  const commands: Command[] = [];
  let runCount = 0;

  const visitSlide = (sl: Slide) => {
    for (const el of sl.elements) {
      if (el.content.type !== "text") continue;
      let changed = false;
      const { type: _t, ...rest } = el.content;
      const next = clone(rest) as TextContent;
      for (const p of next.paragraphs) {
        for (const r of p.runs) {
          if (r.font === from) {
            r.font = to;
            changed = true;
            runCount++;
          }
        }
      }
      if (changed) commands.push({ type: "setTextContent", elementId: el.id, content: next });
    }
  };
  doc.slides.forEach(visitSlide);
  doc.layouts?.forEach(visitSlide);

  let themeChanged = false;
  const theme = clone(doc.theme);
  const targetDocFont = doc.fonts?.find((f) => f.family === to);
  const updateRef = (ref: typeof theme.fonts.heading) => {
    if (ref.family !== from) return;
    ref.family = to;
    if (targetDocFont?.cssUrl) ref.cssUrl = targetDocFont.cssUrl;
    else delete ref.cssUrl;
    if (targetDocFont?.fallback?.length) ref.fallback = [...targetDocFont.fallback];
    themeChanged = true;
  };
  updateRef(theme.fonts.heading);
  updateRef(theme.fonts.body);
  if (themeChanged) commands.push({ type: "setTheme", theme });

  return { commands, runCount, themeChanged };
}

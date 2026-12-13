import type { Command, Element, Frame, Id, Presentation, Section, Slide } from "../model.ts";
import { clone } from "../model.ts";
import { newElement } from "./actions.ts";
import { buildLayout, slideFor } from "./layouts.ts";
import { sectionRanges } from "./sections.ts";
import { currentSlide, editor } from "./store.ts";

/**
 * 확대/축소 (삽입 → 확대/축소): 다른 슬라이드의 축소판 개체.
 * - 슬라이드 확대/축소: 고른 슬라이드마다 개체 하나를 현재 슬라이드에
 * - 구역 확대/축소: 고른 구역마다 (구역 끝까지 보고 돌아온다)
 * - 요약 확대/축소: 고른 슬라이드마다 구역을 만들고, 그 구역들의 확대/축소를 담은 요약 슬라이드를 앞에 새로 넣는다
 * 쇼 동작(확대·돌아오기)은 런타임이 data-zoom-* 속성으로 한다.
 */

type ZoomEl = Element & { content: { type: "zoom"; slideId: Id; section?: boolean; returnToZoom: boolean } };

export const isZoom = (e: Element | undefined | null): e is ZoomEl => e?.content.type === "zoom";

/** 슬라이드 비율을 지키며 area 안에 n 개를 격자로 (가운데 정렬, 간격 gap) */
export function gridFrames(n: number, area: { x: number; y: number; w: number; h: number }, aspect: number, gap = 40): Frame[] {
  if (n <= 0) return [];
  let best = { cols: 1, w: 0 };
  for (let cols = 1; cols <= n; cols++) {
    const rows = Math.ceil(n / cols);
    const w = Math.min((area.w - gap * (cols - 1)) / cols, ((area.h - gap * (rows - 1)) / rows) * aspect);
    if (w > best.w) best = { cols, w };
  }
  const { cols } = best;
  const w = Math.max(40, Math.min(best.w, area.w * 0.45));
  const h = w / aspect;
  const rows = Math.ceil(n / cols);
  const totalH = rows * h + (rows - 1) * gap;
  return Array.from({ length: n }, (_, i) => {
    const r = Math.floor(i / cols);
    const inRow = Math.min(cols, n - r * cols);
    const rowW = inRow * w + (inRow - 1) * gap;
    const c = i % cols;
    return {
      x: Math.round(area.x + (area.w - rowW) / 2 + c * (w + gap)),
      y: Math.round(area.y + (area.h - totalH) / 2 + r * (h + gap)),
      w: Math.round(w),
      h: Math.round(h),
      rotation: 0,
    };
  });
}

function zoomElement(slideId: Id, frame: Frame, section = false): Omit<Element, "id"> {
  return newElement({ type: "zoom", slideId, section, returnToZoom: true }, frame);
}

function stage(doc: Presentation) {
  return { width: doc.meta.size.width || 1920, height: doc.meta.size.height || 1080 };
}

/** 고른 슬라이드(또는 구역의 첫 슬라이드)마다 확대/축소 개체를 현재 슬라이드에 넣는다 */
export async function insertZooms(slideIds: Id[], section = false): Promise<Id[]> {
  const doc = editor().doc;
  const here = currentSlide();
  if (!doc || !here || !slideIds.length) return [];
  const { width, height } = stage(doc);
  const frames = gridFrames(slideIds.length, { x: width * 0.1, y: height * 0.2, w: width * 0.8, h: height * 0.7 }, width / height);
  const commands: Command[] = slideIds.map((id, i) => ({
    type: "insertElement",
    slideId: here.id,
    element: { ...zoomElement(id, frames[i], section), id: "" } as Element,
  }));
  const before = new Set(here.elements.map((e) => e.id));
  if (!(await editor().apply(commands.length === 1 ? commands[0] : { type: "batch", commands }))) return [];
  const added = currentSlide()?.elements.filter((e) => !before.has(e.id)).map((e) => e.id) ?? [];
  editor().setSelection(added);
  if (added.length === 1 && editor().view !== "master") editor().setActiveTab("zoom");
  return added;
}

function freshId(doc: Presentation, prefix: string): Id {
  const used = new Set([...doc.slides.map((s) => s.id), ...(doc.layouts ?? []).map((s) => s.id), ...(doc.sections ?? []).map((s) => s.id)]);
  for (let n = 1; ; n++) {
    const id = `${prefix}${Date.now().toString(36)}${n}`;
    if (!used.has(id)) return id;
  }
}

/** 요약 슬라이드: 제목 "요약" + 구역 확대/축소들 */
function summarySlide(doc: Presentation, id: Id, firsts: Id[]): Slide {
  const layout = doc.layouts?.slice(1).find((l) => l.name === "제목만");
  const slide = layout ? slideFor(doc, layout.id) : clone(buildLayout("title-only", stage(doc)));
  slide.id = id;
  // 마스터가 없는 문서의 기본 레이아웃은 개체 틀 표시가 없다: 첫 상자가 제목
  const title = slide.elements.find((e) => e.placeholder?.kind === "title") ?? (layout ? undefined : slide.elements[0]);
  if (title && title.content.type === "text") {
    const p = title.content.paragraphs[0] ?? { runs: [{ text: "" }], align: "left" as const };
    title.content.paragraphs = [{ ...p, runs: [{ ...(p.runs[0] ?? { text: "" }), text: "요약" }] }];
  }
  const { width, height } = stage(doc);
  const top = title ? title.frame.y + title.frame.h + 40 : height * 0.15;
  const frames = gridFrames(firsts.length, { x: width * 0.08, y: top, w: width * 0.84, h: height - top - height * 0.08 }, width / height);
  firsts.forEach((first, i) => slide.elements.push({ ...zoomElement(first, frames[i], true), id: "" } as Element));
  return slide;
}

/**
 * 요약 확대/축소: 고른 슬라이드마다 구역을 시작하고(이미 구역 시작이면 그대로), 첫 슬라이드 앞에
 * 요약 슬라이드("요약" 구역)를 넣는다. 실행 취소 한 번에 모두 되돌린다.
 */
export async function insertSummaryZoom(slideIds: Id[]): Promise<Id | null> {
  const doc = editor().doc;
  if (!doc || !slideIds.length || editor().view === "master") return null;
  const order = new Map(doc.slides.map((s, i) => [s.id, i]));
  const picked = [...new Set(slideIds)].filter((id) => order.has(id)).sort((a, b) => order.get(a)! - order.get(b)!);
  if (!picked.length) return null;
  const at = order.get(picked[0])!;
  const sections: Section[] = sectionRanges(doc).map((r) => r.section);
  for (const first of picked) {
    if (sections.some((s) => s.first === first)) continue;
    sections.push({ id: freshId(doc, `sec${sections.length}-`), name: `구역 ${sections.length + 1}`, first });
  }
  // 첫 구역 앞 슬라이드가 있으면 "기본 구역"으로 묶는다
  if (at > 0 && !sections.some((s) => s.first === doc.slides[0].id)) sections.push({ id: freshId(doc, "sec0"), name: "기본 구역", first: doc.slides[0].id });
  const summaryId = freshId(doc, "sum");
  sections.push({ id: freshId(doc, "secs"), name: "요약", first: summaryId });
  // 구역 이름은 첫 슬라이드 제목이 있으면 그것으로
  const named = sections.map((s) => {
    if (!picked.includes(s.first) || doc.sections?.some((x) => x.id === s.id)) return s;
    const slide = doc.slides[order.get(s.first)!];
    const title = slideTitle(slide);
    return title ? { ...s, name: title.slice(0, 200) } : s;
  });
  const ok = await editor().apply({
    type: "batch",
    commands: [
      { type: "insertSlide", index: at, slide: summarySlide(doc, summaryId, picked) },
      { type: "setSections", sections: named },
    ],
  });
  if (!ok) return null;
  editor().selectSlide(summaryId);
  return summaryId;
}

function slideTitle(slide: Slide | undefined): string {
  const t = slide?.elements.find((e) => e.placeholder?.kind === "title");
  if (!t || t.content.type !== "text") return "";
  return t.content.paragraphs
    .map((p) => p.runs.map((r) => r.text).join(""))
    .join(" ")
    .trim();
}

/** 선택한 확대/축소 개체 내용 바꾸기 */
export async function editZoom(id: Id, patch: Partial<ZoomEl["content"]>) {
  const el = currentSlide()?.elements.find((e) => e.id === id);
  if (!isZoom(el)) return;
  await editor().apply({ type: "setContent", elementId: id, content: { ...el.content, ...patch } });
}

/** 개체 크기를 슬라이드 비율로 (넓이 유지, 가운데 기준) */
export async function resetZoomSize(id: Id) {
  const doc = editor().doc;
  const el = currentSlide()?.elements.find((e) => e.id === id);
  if (!doc || !el) return;
  const { width, height } = stage(doc);
  const h = Math.round((el.frame.w * height) / width);
  const frame = { ...el.frame, y: Math.round(el.frame.y + (el.frame.h - h) / 2), h };
  await editor().apply({ type: "setFrames", frames: [[id, frame]] });
}

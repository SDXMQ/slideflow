import type { Id, Presentation, Slide } from "../model.ts";

function eqJson(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function hasZoom(slide: Slide): boolean {
  return slide.elements.some((el) => el.content.type === "zoom");
}

/**
 * 이전 문서와 새 문서를 비교해 다시 렌더할 슬라이드·레이아웃 id 목록을 계산한다.
 * - 처음 로드(`prevDoc === null`)이거나 전역 설정(크기·테마·바닥글·글꼴·토큰·중단점·구역·쇼·에셋·슬라이드 순서/숨김)이 바뀌면 전체를 반환.
 * - 레이아웃(마스터 포함)이 바뀌면 바뀐 레이아웃과 모든 슬라이드를 반환.
 * - 그 외에는 내용이 바뀐(또는 캐시에 없는) 슬라이드만 반환하고, 바뀐 슬라이드가 있으면 줌(미니 썸네일)을 품은 슬라이드도 함께 갱신한다.
 */
export function slidesToRender(
  prevDoc: Presentation | null,
  nextDoc: Presentation,
  cachedIds: ReadonlySet<Id>,
): Id[] {
  const nextLayouts = nextDoc.layouts ?? [];
  const allIds = [...nextDoc.slides, ...nextLayouts].map((s) => s.id);
  if (!prevDoc) return allIds;

  const globalChanged =
    !eqJson(prevDoc.meta.size, nextDoc.meta.size) ||
    !eqJson(prevDoc.theme, nextDoc.theme) ||
    !eqJson(prevDoc.footer ?? null, nextDoc.footer ?? null) ||
    !eqJson(prevDoc.fonts ?? [], nextDoc.fonts ?? []) ||
    !eqJson(prevDoc.tokens ?? [], nextDoc.tokens ?? []) ||
    !eqJson(prevDoc.breakpoints ?? [], nextDoc.breakpoints ?? []) ||
    !eqJson(prevDoc.sections ?? [], nextDoc.sections ?? []) ||
    !eqJson(prevDoc.show, nextDoc.show) ||
    !eqJson(prevDoc.assets, nextDoc.assets) ||
    prevDoc.slides.length !== nextDoc.slides.length ||
    prevDoc.slides.some((s, i) => s.id !== nextDoc.slides[i].id || s.hidden !== nextDoc.slides[i].hidden);
  if (globalChanged) return allIds;

  const prevLayouts = prevDoc.layouts ?? [];
  const layoutsChanged =
    prevLayouts.length !== nextLayouts.length ||
    prevLayouts.some((l, i) => l.id !== nextLayouts[i].id || !eqJson(l, nextLayouts[i]));
  if (layoutsChanged) {
    const prevMap = new Map(prevLayouts.map((l) => [l.id, l]));
    const dirtyLayouts = nextLayouts
      .filter((l) => !cachedIds.has(l.id) || !eqJson(prevMap.get(l.id), l))
      .map((l) => l.id);
    return [...new Set([...nextDoc.slides.map((s) => s.id), ...dirtyLayouts])];
  }

  const prevSlideMap = new Map(prevDoc.slides.map((s) => [s.id, s]));
  const dirtySlides = nextDoc.slides
    .filter((s) => !cachedIds.has(s.id) || !eqJson(prevSlideMap.get(s.id), s))
    .map((s) => s.id);
  const dirtyMissingLayouts = nextLayouts.filter((l) => !cachedIds.has(l.id)).map((l) => l.id);

  if (dirtySlides.length > 0) {
    for (const s of nextDoc.slides) {
      if (hasZoom(s) && !dirtySlides.includes(s.id)) dirtySlides.push(s.id);
    }
  }

  return [...dirtySlides, ...dirtyMissingLayouts];
}

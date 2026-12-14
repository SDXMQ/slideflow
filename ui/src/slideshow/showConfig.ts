import type { CustomShow, Id, Presentation, ShowSettings, Slide } from "../model.ts";

/** 쇼에서 실제로 재생할 슬라이드 목록을 결정 (사용자 지정 쇼 -> 범위 지정 -> 숨기지 않은 슬라이드 순) */
export function resolveShowSlides(doc: Presentation, overrideCustomShowId?: Id): Slide[] {
  const show = doc.show;
  const cid = overrideCustomShowId ?? show.activeCustomShow;
  if (cid) {
    const cs = show.customShows?.find((x) => x.id === cid);
    if (cs) {
      const byId = new Map(doc.slides.map((s) => [s.id, s]));
      const chosen = cs.slideIds.map((id) => byId.get(id)).filter((s): s is Slide => !!s);
      if (chosen.length > 0) return chosen;
    }
  }

  const total = doc.slides.length;
  if (total === 0) return [];
  if (show.slideFrom !== undefined || show.slideTo !== undefined) {
    const from = Math.max(1, Math.min(total, Math.round(show.slideFrom ?? 1)));
    const to = Math.max(from, Math.min(total, Math.round(show.slideTo ?? total)));
    const ranged = doc.slides.slice(from - 1, to);
    const vis = ranged.filter((s) => !s.hidden);
    return vis.length > 0 ? vis : ranged;
  }

  const vis = doc.slides.filter((s) => !s.hidden);
  return vis.length > 0 ? vis : doc.slides;
}

/** ShowSettings 패치를 코어 검증 규칙(범위·키오스크 반복 등)에 맞게 정규화 */
export function normalizeShowSettings(cur: ShowSettings, patch: Partial<ShowSettings>, totalSlides: number): ShowSettings {
  const next: ShowSettings = { ...cur, ...patch };
  const maxSlide = Math.max(1, totalSlides);
  if (next.slideFrom !== undefined) {
    next.slideFrom = Number.isFinite(next.slideFrom) ? Math.max(1, Math.min(maxSlide, Math.round(next.slideFrom))) : undefined;
  }
  if (next.slideTo !== undefined) {
    next.slideTo = Number.isFinite(next.slideTo) ? Math.max(1, Math.min(maxSlide, Math.round(next.slideTo))) : undefined;
  }
  if (next.slideFrom !== undefined && next.slideTo !== undefined && next.slideTo < next.slideFrom) {
    next.slideTo = next.slideFrom;
  }
  if (next.kind === "kiosk") {
    next.loopUntilEsc = true;
  }
  if (!next.kind || next.kind === "speaker") delete next.kind;
  if (next.slideFrom === undefined) delete next.slideFrom;
  if (next.slideTo === undefined) delete next.slideTo;
  if (!next.activeCustomShow) delete next.activeCustomShow;
  if (!next.withoutNarration) delete next.withoutNarration;
  if (!next.withoutAnimation) delete next.withoutAnimation;
  if (next.useTimings !== false) delete next.useTimings;
  if (next.showMediaControls !== false) delete next.showMediaControls;
  if (next.customShows && next.customShows.length === 0) delete next.customShows;
  return next;
}

function nextCustomShowId(shows: CustomShow[]): Id {
  const used = new Set(shows.map((s) => s.id));
  let n = shows.length + 1;
  while (used.has(`cs-${n}`)) n++;
  return `cs-${n}`;
}

/** 사용자 지정 쇼를 추가하거나 같은 id 항목을 갱신 */
export function upsertCustomShow(shows: CustomShow[], item: CustomShow): CustomShow[] {
  const id = item.id.trim() || nextCustomShowId(shows);
  const name = (item.name.trim() || "사용자 지정 쇼").slice(0, 120);
  const normalized: CustomShow = { id, name, slideIds: [...item.slideIds] };
  const idx = shows.findIndex((s) => s.id === id);
  if (idx >= 0) {
    return shows.map((s, i) => (i === idx ? normalized : s));
  }
  if (shows.length >= 64) return shows;
  return [...shows, normalized];
}

/** 사용자 지정 쇼 삭제 */
export function deleteCustomShow(shows: CustomShow[], id: Id): CustomShow[] {
  return shows.filter((s) => s.id !== id);
}

/** 사용자 지정 쇼 복제 */
export function duplicateCustomShow(shows: CustomShow[], id: Id): CustomShow[] {
  const src = shows.find((s) => s.id === id);
  if (!src || shows.length >= 64) return shows;
  const copy: CustomShow = {
    id: nextCustomShowId(shows),
    name: `${src.name} (복사)`.slice(0, 120),
    slideIds: [...src.slideIds],
  };
  return [...shows, copy];
}

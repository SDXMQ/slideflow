import type { Command, Element, Id, Presentation } from "../model.ts";

/** 슬라이드 쇼 녹화 시 삽입한 음성 내레이션 오디오 요소인지 판별 */
export function isNarrationElement(el: Element): boolean {
  if (el.content.type !== "audio") return false;
  return !!el.name?.startsWith("녹음 설명") || !!el.content.media.autoplay;
}

/** 지정한 슬라이드들의 녹화 시간 및 내레이션 오디오 요소를 지우는 커맨드 생성 */
export function buildNarrationClearCommands(
  doc: Presentation,
  slideIds: Id[],
  opts: { timings: boolean; narration: boolean },
): Command[] {
  const idSet = new Set(slideIds);
  const cmds: Command[] = [];
  for (const s of doc.slides) {
    if (!idSet.has(s.id)) continue;
    if (opts.timings && s.transition.advanceAfterMs != null) {
      cmds.push({
        type: "setSlideTransition",
        slideId: s.id,
        transition: { ...s.transition, advanceAfterMs: null },
      });
    }
    if (opts.narration) {
      for (const el of s.elements) {
        if (isNarrationElement(el)) {
          cmds.push({ type: "deleteElement", elementId: el.id });
        }
      }
    }
  }
  return cmds;
}

/** 비디오 내보내기 시 각 슬라이드의 재생 길이(ms) 계산 (advanceAfterMs 우선, 없으면 기본 초) */
export function computeSlideDurations(doc: Presentation, slideIds: Id[], defaultSec: number): number[] {
  const fallbackMs = Math.max(500, Math.round(defaultSec * 1000));
  const map = new Map(doc.slides.map((s) => [s.id, s]));
  return slideIds.map((id) => {
    const ms = map.get(id)?.transition.advanceAfterMs;
    return typeof ms === "number" && Number.isFinite(ms) && ms > 0 ? Math.max(500, ms) : fallbackMs;
  });
}

/** 녹화 경과 시간 포맷 (mm:ss) */
export function formatRecTime(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000));
  const m = String(Math.floor(sec / 60)).padStart(2, "0");
  const s = String(sec % 60).padStart(2, "0");
  return `${m}:${s}`;
}

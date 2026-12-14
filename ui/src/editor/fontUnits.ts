/**
 * 글꼴 크기 단위.
 * 문서(Run.size)는 스테이지 기준 px 로 저장하고, 리본·미니 도구 모음은 pt 로 보여 주고 받는다.
 * 슬라이드 높이를 7.5in = 540pt 로 보고 환산한다 (1920×1080 이면 1pt = 2px).
 * 예전에는 px 숫자를 그대로 보여 줘서 "32" 를 고르면 32px(=16pt)로 아주 작게 나왔다.
 */
export const SLIDE_HEIGHT_PT = 540;
const FALLBACK_STAGE_HEIGHT = 1080;

/** 크기 목록 (pt) */
export const FONT_SIZES_PT = [8, 9, 10, 10.5, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 44, 48, 54, 60, 66, 72, 80, 88, 96, 120, 144];
/** 크기가 지정되지 않은 런을 보여 줄 때 쓰는 값 (px, 새 텍스트 상자 기본값과 같다) */
export const DEFAULT_SIZE_PX = 32;
/** 입력 가능한 최대 크기 (px) */
export const MAX_SIZE_PX = 800;

export function pxPerPt(stageHeight?: number): number {
  const h = stageHeight && Number.isFinite(stageHeight) && stageHeight > 0 ? stageHeight : FALLBACK_STAGE_HEIGHT;
  return h / SLIDE_HEIGHT_PT;
}

/** px → pt (0.5pt 단위로 반올림) */
export function pxToPt(px: number, stageHeight?: number): number {
  return Math.round((px / pxPerPt(stageHeight)) * 2) / 2;
}

/** pt → px (소수 둘째 자리까지) */
export function ptToPx(pt: number, stageHeight?: number): number {
  return Math.round(pt * pxPerPt(stageHeight) * 100) / 100;
}

/** 크기 칸에 보일 글자 ("32", "10.5") */
export function formatPt(px: number | undefined, stageHeight?: number): string {
  return String(pxToPt(px && px > 0 ? px : DEFAULT_SIZE_PX, stageHeight));
}

/** 크기 칸에 입력한 pt 글자 → 저장할 px. 숫자가 아니거나 0 이하면 null */
export function parsePtInput(text: string, stageHeight?: number): number | null {
  const pt = parseFloat(text.replace(/pt$/i, "").trim());
  if (!Number.isFinite(pt) || pt <= 0) return null;
  return Math.min(MAX_SIZE_PX, ptToPx(pt, stageHeight));
}

/** 글꼴 크기 크게/작게: 지금 크기(px)에서 목록의 다음/이전 pt 로 (목록 밖이면 4pt / 1pt 씩) */
export function stepSizePx(curPx: number | undefined, dir: 1 | -1, stageHeight?: number): number {
  const cur = pxToPt(curPx && curPx > 0 ? curPx : DEFAULT_SIZE_PX, stageHeight);
  const next =
    dir > 0
      ? (FONT_SIZES_PT.find((s) => s > cur) ?? cur + 12)
      : ([...FONT_SIZES_PT].reverse().find((s) => s < cur) ?? Math.max(1, cur - 1));
  return Math.min(MAX_SIZE_PX, ptToPx(next, stageHeight));
}

import { create } from "zustand";
import { type Breakpoint, type BreakpointKind, type Command, type Element, type Frame, type Id, type Presentation, type ResponsiveStyle } from "../model.ts";
import { editor, useEditor } from "./store.ts";

/**
 * 반응형 미리보기 (프론트엔드 모드). 태블릿·모바일을 고르면 캔버스가 그 화면 크기로 바뀌고,
 * 옮기거나 크기를 바꾼 값은 데스크톱 대신 그 중단점의 재정의로 저장된다.
 * 내보낸 웹에서는 @media (max-width) 규칙이 된다 (코어 responsive.rs).
 */

export type Viewport = "desktop" | BreakpointKind;

export const VIEWPORT_LABEL: Record<Viewport, string> = { desktop: "데스크톱", tablet: "태블릿", mobile: "모바일" };
export const BP_ORDER: BreakpointKind[] = ["tablet", "mobile"];

export const DEFAULT_BREAKPOINTS: Record<BreakpointKind, Breakpoint> = {
  tablet: { kind: "tablet", maxWidth: 1024, width: 768, height: 1024 },
  mobile: { kind: "mobile", maxWidth: 640, width: 390, height: 844 },
};

export const useViewport = create<{ viewport: Viewport; set: (v: Viewport) => void }>((set) => ({
  viewport: "desktop",
  set: (viewport) => set({ viewport }),
}));

export function breakpointOf(doc: Presentation | null | undefined, kind: Viewport): Breakpoint | undefined {
  return kind === "desktop" ? undefined : doc?.breakpoints?.find((b) => b.kind === kind);
}

/** 지금 미리보는 중단점 (문서에 없거나 프레젠테이션 모드면 데스크톱) */
export function activeBreakpoint(): Breakpoint | undefined {
  const s = editor();
  if (s.mode !== "frontend") return undefined;
  return breakpointOf(s.doc, useViewport.getState().viewport);
}

/** 훅: 미리보는 중단점 */
export function useActiveBreakpoint(): Breakpoint | undefined {
  const viewport = useViewport((v) => v.viewport);
  const frontend = useEditor((s) => s.mode === "frontend");
  const bps = useEditor((s) => s.doc?.breakpoints);
  return frontend && viewport !== "desktop" ? bps?.find((b) => b.kind === viewport) : undefined;
}

/** 이 중단점까지 쌓인 클래스 (모바일은 태블릿 재정의 위에 덮으므로 둘 다) */
export function previewClasses(doc: Presentation | null | undefined, bp: Breakpoint | undefined): string {
  if (!bp) return "";
  const upto = BP_ORDER.slice(0, BP_ORDER.indexOf(bp.kind) + 1).filter((k) => breakpointOf(doc, k));
  return upto.map((k) => ` sf-bp-${k}`).join("");
}

/** 이 중단점에서 보이는 위치·크기 (재정의 없으면 태블릿 → 데스크톱 값) */
export function frameAt(doc: Presentation | null | undefined, el: Element, bp: Breakpoint | undefined): Frame {
  if (!bp) return el.frame;
  let f = el.frame;
  for (const k of BP_ORDER.slice(0, BP_ORDER.indexOf(bp.kind) + 1)) {
    if (!breakpointOf(doc, k)) continue;
    const r = el.web?.responsive?.find((x) => x.breakpoint === k);
    if (r?.frame) f = r.frame;
  }
  return f;
}

/** 지금 화면(데스크톱·중단점)에서의 위치·크기 */
export const frameOf = (el: Element) => frameAt(editor().doc, el, activeBreakpoint());

/** 위치·크기 저장 커맨드: 중단점 미리보기 중이면 그 중단점 재정의로 */
export function framesCommand(frames: [Id, Frame][]): Command {
  const bp = activeBreakpoint();
  return bp ? { type: "setResponsiveFrames", breakpoint: bp.kind, frames } : { type: "setFrames", frames };
}

/** 중단점 켜기·끄기 */
export async function toggleBreakpoint(kind: BreakpointKind, on: boolean) {
  const cur = editor().doc?.breakpoints ?? [];
  const next = on ? [...cur.filter((b) => b.kind !== kind), DEFAULT_BREAKPOINTS[kind]] : cur.filter((b) => b.kind !== kind);
  const ok = await editor().apply({ type: "setBreakpoints", breakpoints: next });
  if (ok && !on && useViewport.getState().viewport === kind) useViewport.getState().set("desktop");
  return ok;
}

export async function updateBreakpoint(kind: BreakpointKind, patch: Partial<Breakpoint>) {
  const next = (editor().doc?.breakpoints ?? []).map((b) => (b.kind === kind ? { ...b, ...patch } : b));
  return editor().apply({ type: "setBreakpoints", breakpoints: next });
}

/** 화면 고르기. 켜지 않은 중단점이면 기본값으로 켠다 */
export async function showViewport(v: Viewport) {
  if (v !== "desktop" && !breakpointOf(editor().doc, v) && !(await toggleBreakpoint(v, true))) return;
  useViewport.getState().set(v);
}

export function responsiveOf(el: Element, kind: BreakpointKind): ResponsiveStyle | undefined {
  return el.web?.responsive?.find((r) => r.breakpoint === kind);
}

/** 요소의 한 중단점 재정의 바꾸기 (null 이면 지우기) */
export async function setResponsive(el: Element, kind: BreakpointKind, patch: Partial<ResponsiveStyle> | null) {
  const rest = (el.web?.responsive ?? []).filter((r) => r.breakpoint !== kind);
  const cur = responsiveOf(el, kind) ?? { breakpoint: kind };
  const next = patch ? [...rest, { ...cur, ...patch, breakpoint: kind }] : rest;
  return editor().apply({ type: "setResponsive", elementId: el.id, responsive: next });
}

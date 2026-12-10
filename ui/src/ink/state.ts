import { create } from "zustand";
import { persist } from "zustand/middleware";

/**
 * 그리기 탭 펜 설정 (프런트 전용, localStorage 에 기억). 문서와 무관하므로 코어에 두지 않는다.
 * 캔버스 도구 값: "pen" | "highlighter" | "eraser" | "lasso" (editor().setTool).
 */

export interface PenPreset {
  color: string;
  /** 스테이지 px */
  width: number;
}

export const INK_TOOLS = ["pen", "highlighter", "eraser", "lasso"] as const;
export type InkTool = (typeof INK_TOOLS)[number];
export const isInkTool = (t: string): t is InkTool => (INK_TOOLS as readonly string[]).includes(t);

export const PEN_WIDTHS = [1, 2, 4, 8, 16];
export const HIGHLIGHTER_WIDTHS = [8, 12, 16, 24, 32];
export const HIGHLIGHTER_OPACITY = 0.5;

interface InkState {
  pens: PenPreset[];
  activePen: number;
  highlighter: PenPreset;
  setActivePen: (i: number) => void;
  setPen: (i: number, patch: Partial<PenPreset>) => void;
  setHighlighter: (patch: Partial<PenPreset>) => void;
}

export const useInk = create<InkState>()(
  persist(
    (set) => ({
      pens: [
        { color: "#000000", width: 2 },
        { color: "#c00000", width: 2 },
        { color: "#0070c0", width: 4 },
      ],
      activePen: 0,
      highlighter: { color: "#ffff00", width: 16 },
      setActivePen: (activePen) => set({ activePen }),
      setPen: (i, patch) => set((s) => ({ pens: s.pens.map((p, j) => (j === i ? { ...p, ...patch } : p)) })),
      setHighlighter: (patch) => set((s) => ({ highlighter: { ...s.highlighter, ...patch } })),
    }),
    { name: "slideflow.ink" },
  ),
);

/** 현재 도구로 그을 획의 모양. 펜 도구가 아니면 null */
export function currentStrokeStyle(tool: string) {
  const s = useInk.getState();
  if (tool === "pen") {
    const p = s.pens[s.activePen] ?? s.pens[0];
    return { color: p.color, width: p.width, opacity: 1, highlighter: false };
  }
  if (tool === "highlighter") {
    return { color: s.highlighter.color, width: s.highlighter.width, opacity: HIGHLIGHTER_OPACITY, highlighter: true };
  }
  return null;
}

import { invoke } from "@tauri-apps/api/core";
import { create } from "zustand";
import { hasBackend } from "../ipc.ts";
import type { Command, Element, Frame, Id, PathContent, ShapeKind, SubPath } from "../model.ts";
import { fromStage, mapSubpaths, toLocal, type Pt } from "../shapes/pathGeom.ts";
import { batch } from "./actions.ts";
import { findElement } from "./objects.ts";
import { editor, selectedElements } from "./store.ts";

/**
 * 점 편집 모드 (도형·경로 도형의 꼭짓점과 곡선 핸들을 직접 끈다).
 * 도형은 처음 고칠 때 경로 도형으로 바뀐다 (같은 요소 id·서식·애니메이션 유지). 고칠 때마다 Undo 1단계.
 */

/** 점 편집을 할 수 있는 개체 (선 같은 열린 도형도 된다) */
export const canEditPoints = (el: Element | undefined): el is Element => !!el && !el.locked && (el.content.type === "path" || el.content.type === "shape");

export interface NodeRef {
  sub: number;
  node: number;
}

interface PointEditState {
  elementId: Id | null;
  /** 아직 경로 도형이 아닌 도형의 윤곽 (코어가 만든 것) */
  outline: PathContent | null;
  selected: NodeRef | null;
  start: (id?: Id) => Promise<void>;
  select: (n: NodeRef | null) => void;
  finish: () => void;
}

export const usePointEdit = create<PointEditState>()((set) => ({
  elementId: null,
  outline: null,
  selected: null,
  start: async (id) => {
    const el = id ? findElement(id) : selectedElements()[0];
    if (!canEditPoints(el)) return;
    editor().setSelection([el.id]);
    let outline: PathContent | null = null;
    if (el.content.type === "shape") {
      if (!hasBackend) return;
      try {
        outline = await invoke<PathContent>("shape_outline", {
          elementId: el.id,
        });
      } catch (e) {
        editor().setError(String(e));
        return;
      }
    }
    set({ elementId: el.id, outline, selected: null });
  },
  select: (selected) => set({ selected }),
  finish: () => set({ elementId: null, outline: null, selected: null }),
}));

/** 지금 편집할 경로 내용 (경로 도형이면 문서의 것, 도형이면 윤곽) */
export function editingContent(el: Element | undefined, outline: PathContent | null): PathContent | null {
  if (!el) return null;
  if (el.content.type === "path") return el.content;
  return outline;
}

const rot = ([x, y]: Pt, deg: number): Pt => {
  const a = (deg * Math.PI) / 180;
  return [x * Math.cos(a) - y * Math.sin(a), x * Math.sin(a) + y * Math.cos(a)];
};

/** 스테이지 좌표 → 요소 안 좌표 (회전 반영, 원점 = frame 왼쪽 위) */
export function stageToLocal(f: Frame, p: Pt): Pt {
  const [dx, dy] = rot([p[0] - (f.x + f.w / 2), p[1] - (f.y + f.h / 2)], -f.rotation);
  return [dx + f.w / 2, dy + f.h / 2];
}

/**
 * 요소 안 px 하위 경로로 고친 결과를 커밋. 경계가 바뀌면 frame 도 맞춘다
 * (회전한 요소는 새 경계의 가운데를 회전에 맞춰 옮긴다).
 */
export async function commitPoints(el: Element, subs: SubPath[], evenodd?: boolean): Promise<boolean> {
  const { frame: box, content } = fromStage(subs, !!evenodd);
  const f = el.frame;
  const [ox, oy] = rot([box.x + box.w / 2 - f.w / 2, box.y + box.h / 2 - f.h / 2], f.rotation);
  const cx = f.x + f.w / 2 + ox;
  const cy = f.y + f.h / 2 + oy;
  const frame: Frame = {
    ...f,
    x: Math.round((cx - box.w / 2) * 100) / 100,
    y: Math.round((cy - box.h / 2) * 100) / 100,
    w: box.w,
    h: box.h,
  };
  const cmds: Command[] = [
    {
      type: "setContent",
      elementId: el.id,
      content: { type: "path", ...content },
    } as Command,
  ];
  if ((["x", "y", "w", "h"] as const).some((k) => Math.abs(frame[k] - f[k]) > 0.01)) cmds.push({ type: "setFrames", frames: [[el.id, frame]] } as Command);
  return editor().apply(batch(cmds));
}

/** 경로 내용 → 요소 안 px (편집 중 계산용) */
export const localSubpaths = (el: Element, c: PathContent) => toLocal(c, el.frame.w, el.frame.h);

/** 하위 경로 깊은 복사 (끄는 동안 고칠 사본) */
export const cloneSubs = (subs: SubPath[]) => mapSubpaths(subs, (p) => [p[0], p[1]]);

/** 도형 병합 (합치기·결합·조각·교차·빼기). 선택 순서의 첫 도형이 결과를 이어받는다 */
export type MergeOp = "union" | "combine" | "fragment" | "intersect" | "subtract";

export const MERGE_OPS: [MergeOp, string][] = [
  ["union", "통합"],
  ["combine", "결합"],
  ["fragment", "조각"],
  ["intersect", "교차"],
  ["subtract", "빼기"],
];

/** 병합할 수 있는 선택인지 (닫힌 도형·경로 도형 둘 이상) */
export function canMerge(els: Element[]): boolean {
  const LINES = new Set<ShapeKind>(["line"]);
  return (
    els.length >= 2 &&
    els.every(
      (e) =>
        !e.locked && ((e.content.type === "shape" && !LINES.has(e.content.shape)) || (e.content.type === "path" && e.content.subpaths.some((s) => s.closed))),
    )
  );
}

export async function mergeSelection(op: MergeOp) {
  const ids = editor().selection;
  if (!hasBackend || ids.length < 2) return;
  try {
    const cmd = await invoke<Command>("merge_shapes_command", {
      elementIds: ids,
      op,
    });
    if (await editor().apply(cmd)) editor().setSelection([ids[0]]);
  } catch (e) {
    editor().setError(String(e));
  }
}

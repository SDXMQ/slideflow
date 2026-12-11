import {
  AlignCenterHorizontal,
  AlignCenterVertical,
  AlignEndHorizontal,
  AlignEndVertical,
  AlignHorizontalDistributeCenter,
  AlignStartHorizontal,
  AlignStartVertical,
  AlignVerticalDistributeCenter,
  ArrowDown,
  ArrowUp,
  BringToFront,
  RotateCcw,
  RotateCw,
  SendToBack,
  Group,
  Ungroup,
} from "lucide-react";
import { boundsOf } from "../../../canvas/geometry.ts";
import { batch, groupSelection, selectionHasGroup, ungroupSelection } from "../../../editor/actions.ts";
import { activeBreakpoint, frameOf, framesCommand } from "../../../editor/breakpoint.ts";
import { currentSlide, editor, selectedElements } from "../../../editor/store.ts";
import type { Command, Frame, Id } from "../../../model.ts";
import { MenuHeader, MenuItem, MenuSeparator } from "../../components.tsx";

type Order = "front" | "forward" | "backward" | "back";

/** z-order 변경: 로컬로 순서를 시뮬레이션해 setZIndex 를 차례로 만든다 */
export function reorder(kind: Order) {
  const slide = currentSlide();
  const sel = new Set(editor().selection);
  if (!slide || sel.size === 0) return;
  const ids = slide.elements.map((e) => e.id);
  const cmds: Command[] = [];
  const move = (id: Id, to: number) => {
    const from = ids.indexOf(id);
    if (from === to) return;
    ids.splice(from, 1);
    ids.splice(to, 0, id);
    cmds.push({ type: "setZIndex", elementId: id, index: to });
  };
  const selected = ids.filter((id) => sel.has(id));
  if (kind === "front") selected.forEach((id) => move(id, ids.length - 1));
  if (kind === "back") [...selected].reverse().forEach((id) => move(id, 0));
  if (kind === "forward")
    [...selected].reverse().forEach((id) => {
      const i = ids.indexOf(id);
      if (i < ids.length - 1 && !sel.has(ids[i + 1])) move(id, i + 1);
    });
  if (kind === "backward")
    selected.forEach((id) => {
      const i = ids.indexOf(id);
      if (i > 0 && !sel.has(ids[i - 1])) move(id, i - 1);
    });
  if (cmds.length) editor().apply(batch(cmds));
}

type AlignKind = "left" | "center" | "right" | "top" | "middle" | "bottom";

/** 맞춤: 하나만 선택하면 슬라이드 기준, 여럿이면 선택 영역 기준 (회전 포함 경계 상자) */
export function align(kind: AlignKind) {
  const els = selectedElements()
    .filter((e) => !e.locked)
    .map((e) => ({ ...e, frame: frameOf(e) }));
  const doc = editor().doc;
  if (!els.length || !doc) return;
  const area = els.length === 1 ? { x: 0, y: 0, w: activeBreakpoint()?.width ?? doc.meta.size.width, h: activeBreakpoint()?.height ?? doc.meta.size.height } : boundsOf(els.map((e) => e.frame));
  const frames: [Id, Frame][] = els.map((e) => {
    const b = boundsOf([e.frame]);
    let dx = 0;
    let dy = 0;
    if (kind === "left") dx = area.x - b.x;
    if (kind === "center") dx = area.x + area.w / 2 - (b.x + b.w / 2);
    if (kind === "right") dx = area.x + area.w - (b.x + b.w);
    if (kind === "top") dy = area.y - b.y;
    if (kind === "middle") dy = area.y + area.h / 2 - (b.y + b.h / 2);
    if (kind === "bottom") dy = area.y + area.h - (b.y + b.h);
    return [e.id, { ...e.frame, x: e.frame.x + dx, y: e.frame.y + dy }];
  });
  editor().apply(framesCommand(frames));
}

/** 가로/세로 간격 동일하게 (3개 이상) */
export function distribute(axis: "h" | "v") {
  const els = selectedElements()
    .filter((e) => !e.locked)
    .map((e) => ({ ...e, frame: frameOf(e) }));
  if (els.length < 3) return;
  const items = els.map((e) => ({ e, b: boundsOf([e.frame]) })).sort((a, b) => (axis === "h" ? a.b.x - b.b.x : a.b.y - b.b.y));
  const first = items[0].b;
  const last = items[items.length - 1].b;
  const total = items.reduce((s, it) => s + (axis === "h" ? it.b.w : it.b.h), 0);
  const span = axis === "h" ? last.x + last.w - first.x : last.y + last.h - first.y;
  const gap = (span - total) / (items.length - 1);
  let pos = axis === "h" ? first.x : first.y;
  const frames: [Id, Frame][] = items.map(({ e, b }) => {
    const d = pos - (axis === "h" ? b.x : b.y);
    pos += (axis === "h" ? b.w : b.h) + gap;
    return [e.id, axis === "h" ? { ...e.frame, x: e.frame.x + d } : { ...e.frame, y: e.frame.y + d }];
  });
  editor().apply(framesCommand(frames));
}

export function rotateBy(deg: number) {
  const els = selectedElements()
    .filter((e) => !e.locked)
    .map((e) => ({ ...e, frame: frameOf(e) }));
  if (els.length) editor().apply(framesCommand(els.map((e) => [e.id, { ...e.frame, rotation: (((e.frame.rotation + deg) % 360) + 360) % 360 }])));
}

/** 홈 탭 "정렬" 드롭다운 내용 */
export function ArrangeMenu({ close }: { close: () => void }) {
  const n = editor().selection.length;
  const run = (fn: () => void) => () => {
    close();
    fn();
  };
  return (
    <>
      <MenuHeader>개체 순서</MenuHeader>
      <MenuItem icon={BringToFront} label="맨 앞으로 가져오기" onClick={run(() => reorder("front"))} />
      <MenuItem icon={ArrowUp} label="앞으로 가져오기" onClick={run(() => reorder("forward"))} />
      <MenuItem icon={ArrowDown} label="뒤로 보내기" onClick={run(() => reorder("backward"))} />
      <MenuItem icon={SendToBack} label="맨 뒤로 보내기" onClick={run(() => reorder("back"))} />
      <MenuSeparator />
      <MenuHeader>맞춤 {n === 1 ? "(슬라이드 기준)" : "(선택 개체 기준)"}</MenuHeader>
      <MenuItem icon={AlignStartVertical} label="왼쪽 맞춤" onClick={run(() => align("left"))} />
      <MenuItem icon={AlignCenterVertical} label="가운데 맞춤" onClick={run(() => align("center"))} />
      <MenuItem icon={AlignEndVertical} label="오른쪽 맞춤" onClick={run(() => align("right"))} />
      <MenuItem icon={AlignStartHorizontal} label="위쪽 맞춤" onClick={run(() => align("top"))} />
      <MenuItem icon={AlignCenterHorizontal} label="중간 맞춤" onClick={run(() => align("middle"))} />
      <MenuItem icon={AlignEndHorizontal} label="아래쪽 맞춤" onClick={run(() => align("bottom"))} />
      <MenuItem icon={AlignHorizontalDistributeCenter} label="가로 간격을 동일하게" disabled={n < 3} onClick={run(() => distribute("h"))} />
      <MenuItem icon={AlignVerticalDistributeCenter} label="세로 간격을 동일하게" disabled={n < 3} onClick={run(() => distribute("v"))} />
      <MenuSeparator />
      <MenuHeader>그룹</MenuHeader>
      <MenuItem icon={Group} label="그룹 (Ctrl+G)" disabled={n < 2} onClick={run(groupSelection)} />
      <MenuItem icon={Ungroup} label="그룹 해제 (Ctrl+Shift+G)" disabled={!selectionHasGroup()} onClick={run(ungroupSelection)} />
      <MenuSeparator />
      <MenuHeader>회전</MenuHeader>
      <MenuItem icon={RotateCw} label="오른쪽으로 90도 회전" onClick={run(() => rotateBy(90))} />
      <MenuItem icon={RotateCcw} label="왼쪽으로 90도 회전" onClick={run(() => rotateBy(-90))} />
    </>
  );
}

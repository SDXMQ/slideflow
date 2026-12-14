import { ChevronsDown, ChevronsUp, Clock, CopyPlus, Link2, MousePointerClick, Play, Plus, Repeat, Replace, Trash2, Undo2, Zap } from "lucide-react";
import { currentSlide, editor } from "../editor/store.ts";
import type { AfterAnim, Animation } from "../model.ts";
import type { ContextMenuItem } from "../shell/ContextMenu.tsx";
import { previewAnimations } from "../slideshow/preview.ts";
import {
  addAnimation,
  changeEffect,
  deleteAnim,
  duplicateAnim,
  KIND_ICON,
  KIND_LABEL,
  PRESETS,
  presetInfo,
  reorder,
  slideSequence,
  stepOf,
  triggerChoices,
  triggerKey,
  triggerPatch,
  updateAnim,
  useAnimSel,
  type AnimKind,
  type AnimRef,
  type PresetInfo,
} from "./sequence.ts";

const sep: ContextMenuItem = { label: "", separator: true };
const KINDS: AnimKind[] = ["entrance", "emphasis", "exit"];

/** 반복 선택지: [표시, 값] */
export const REPEATS: { label: string; patch: Partial<Animation> }[] = [
  { label: "없음", patch: { repeat: undefined, repeatUntil: undefined } },
  ...[2, 3, 4, 5, 10].map((n) => ({ label: `${n}번`, patch: { repeat: n, repeatUntil: undefined } })),
  { label: "다음 클릭할 때까지", patch: { repeat: undefined, repeatUntil: "next-click" as const } },
  { label: "슬라이드 끝까지", patch: { repeat: undefined, repeatUntil: "end-of-slide" as const } },
];
export const repeatIndex = (a: Animation) =>
  a.repeatUntil === "next-click" ? REPEATS.length - 2 : a.repeatUntil === "end-of-slide" ? REPEATS.length - 1 : Math.max(0, REPEATS.findIndex((r) => r.patch.repeat === a.repeat));

/** 애니메이션 후 선택지 */
export const AFTERS: { value: AfterAnim | undefined; label: string }[] = [
  { value: undefined, label: "흐리게 안 함" },
  { value: "dim", label: "회색으로 흐리게" },
  { value: "hide", label: "애니메이션 후 숨기기" },
  { value: "hide-on-click", label: "다음 클릭 시 숨기기" },
];

/** 종류별 효과 하위 메뉴 */
export function presetSubmenus(onPick: (p: PresetInfo) => void, current?: PresetInfo): ContextMenuItem[] {
  return KINDS.map((kind) => ({
    label: KIND_LABEL[kind],
    icon: KIND_ICON[kind],
    children: PRESETS.filter((p) => p.kind === kind).map((p) => ({
      label: p.label,
      checked: !!current && current.preset === p.preset,
      onClick: () => onPick(p),
    })),
  }));
}

/** 요소(들)에 효과 추가 하위 메뉴 (캔버스 우클릭·애니메이션 창) */
export function addAnimItem(ids?: string[]): ContextMenuItem {
  return { label: "애니메이션 추가", icon: Plus, children: presetSubmenus((p) => void addAnimation(p, ids)) };
}

/** 애니메이션 하나의 우클릭 메뉴 (애니메이션 창 행·표 칩·캔버스 번호표) */
export function animMenu(ref: AnimRef): ContextMenuItem[] {
  const slide = currentSlide();
  const seq = slideSequence(slide);
  const pos = seq.findIndex((s) => s.elementId === ref.elementId && s.index === ref.index);
  const it = seq[pos];
  if (!slide || !it) return [];
  const a = it.anim;
  const info = presetInfo(a.preset);
  const set = (patch: Partial<Animation>) => () => void updateAnim(patch, ref);
  const select = () => {
    useAnimSel.getState().setSel(ref);
    editor().setSelection([ref.elementId]);
  };
  select();
  const isSeq = !a.triggerEl && !a.bookmarkTrigger;
  return [
    { label: "클릭할 때 시작", icon: MousePointerClick, checked: a.trigger === "on-click" && isSeq, onClick: set({ trigger: "on-click", triggerEl: undefined, bookmarkTrigger: undefined }) },
    { label: "이전 효과와 함께 시작", icon: Link2, checked: a.trigger === "with-previous" && isSeq, onClick: set({ trigger: "with-previous", triggerEl: undefined, bookmarkTrigger: undefined }) },
    { label: "이전 효과 다음에 시작", icon: Clock, checked: a.trigger === "after-previous" && isSeq, onClick: set({ trigger: "after-previous", triggerEl: undefined, bookmarkTrigger: undefined }) },
    sep,
    { label: "효과 바꾸기", icon: Replace, children: presetSubmenus((p) => void changeEffect(ref, p), info) },
    { label: "효과 복제", icon: CopyPlus, hint: "함께 재생", onClick: () => void duplicateAnim(ref) },
    addAnimItem([ref.elementId]),
    sep,
    {
      label: "반복",
      icon: Repeat,
      children: REPEATS.map((r, i) => ({ label: r.label, checked: repeatIndex(a) === i, onClick: set(r.patch) })),
    },
    { label: "재생 후 되감기", icon: Undo2, checked: !!a.rewind, onClick: set({ rewind: a.rewind ? undefined : true }) },
    {
      label: "애니메이션 후",
      children: AFTERS.map((x) => ({ label: x.label, checked: a.after === x.value, onClick: set({ after: x.value }) })),
    },
    {
      label: "트리거",
      icon: Zap,
      children: [
        { label: "클릭 순서대로", checked: !a.triggerEl, onClick: set(triggerPatch("")) },
        sep,
        ...triggerChoices(slide, ref.elementId).map(
          (c): ContextMenuItem => ({ label: c.mark ? `${c.label}에 닿을 때` : c.label, checked: triggerKey(a) === c.value, onClick: set(triggerPatch(c.value)) }),
        ),
      ],
    },
    sep,
    { label: "앞으로 이동", icon: ChevronsUp, disabled: pos <= 0, onClick: () => void reorder(pos, pos - 1) },
    { label: "뒤로 이동", icon: ChevronsDown, disabled: pos >= seq.length - 1, onClick: () => void reorder(pos, pos + 1) },
    { label: "이 클릭 미리 보기", icon: Play, disabled: it.step < 0, onClick: () => previewAnimations(stepOf(ref)) },
    sep,
    { label: "제거", icon: Trash2, hint: "Del", onClick: () => void deleteAnim(ref) },
  ];
}

import { batch, newElement, textContent } from "../editor/actions.ts";
import { currentSlide, editor } from "../editor/store.ts";
import type { Command, Element, Id, Interaction, InteractionAction, Slide } from "../model.ts";

/**
 * 인터랙션: 요소를 누르거나 마우스를 올리면 다른 요소를 보이기·숨기기, 효과 재생, 슬라이드 이동, 링크 열기.
 * 슬라이드 쇼와 내보낸 HTML 에서 동작하고 (runtime/effects/interact.js), 키보드(Tab·Enter·Space)로도 쓸 수 있다.
 */

export const ACTION_LABEL: Record<InteractionAction["type"], string> = {
  show: "요소 보이기",
  hide: "요소 숨기기",
  toggle: "보이기/숨기기 바꾸기",
  play: "효과 재생",
  goToSlide: "슬라이드로 이동",
  nextSlide: "다음 슬라이드",
  prevSlide: "이전 슬라이드",
  openLink: "링크 열기",
  script: "스크립트 함수 실행",
};

/** 스크립트 함수 이름: 영문자로 시작, 영문·숫자·-·_ (코어 is_web_name 과 같음) */
export const isHandlerName = (s: string) => /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(s);

export function defaultAction(type: InteractionAction["type"], slide: Slide | undefined, self: Id): InteractionAction {
  const other = slide?.elements.find((e) => e.id !== self)?.id ?? self;
  switch (type) {
    case "show":
    case "hide":
    case "toggle":
      return { type, targets: other ? [other] : [] };
    case "play":
      return { type, target: other, preset: "pulse" };
    case "goToSlide":
      return { type, slideId: editor().doc?.slides[0]?.id ?? "" };
    case "openLink":
      return { type, url: "https://" };
    case "script":
      return { type, name: "onClick" };
    default:
      return { type };
  }
}

export async function setInteractions(el: Element, interactions: Interaction[], startHidden = !!el.startHidden) {
  return editor().apply({ type: "setInteractions", elementId: el.id, interactions, startHidden });
}

/* ---------- 만들기: 탭, 퀴즈 ---------- */

function freshId(slide: Slide, used: Set<Id>): Id {
  const all = new Set([...(editor().doc?.slides.flatMap((s) => s.elements.map((e) => e.id)) ?? []), ...slide.elements.map((e) => e.id), ...used]);
  let id = "";
  do id = `i${Math.random().toString(36).slice(2, 10)}`;
  while (all.has(id));
  used.add(id);
  return id;
}

function box(
  id: Id,
  text: string,
  frame: { x: number; y: number; w: number; h: number },
  fill: string | null,
  color: string,
  size: number,
  center: boolean,
): Element {
  const base = newElement({ type: "text", ...textContent(text, { size, color, bold: center }, { align: center ? "center" : "left" }) }, frame);
  const el = { ...base, id } as Element;
  if (el.content.type === "text") el.content.verticalAlign = center ? "middle" : "top";
  el.style = { ...el.style, fill: fill ? { type: "solid", color: fill } : { type: "none" }, radius: fill ? 16 : 0 };
  return el;
}

async function insertAll(els: Element[]) {
  const slide = currentSlide();
  if (!slide) return;
  const cmds: Command[] = els.map((element) => ({ type: "insertElement", slideId: slide.id, element }));
  if (await editor().apply(batch(cmds))) editor().setSelection(els.map((e) => e.id));
}

const accent = (i: number) => editor().doc?.theme.colors[i] ?? ["#2563eb", "#16a34a", "#f59e0b", "#dc2626"][i % 4];

/** 탭 3개: 탭을 누르면 그 내용만 보인다. 첫 탭 내용만 처음에 보인다 */
export async function insertTabs(n = 3) {
  const slide = currentSlide();
  const size = editor().doc?.meta.size ?? { width: 1920, height: 1080 };
  if (!slide) return;
  const used = new Set<Id>();
  const tabIds = Array.from({ length: n }, () => freshId(slide, used));
  const panelIds = Array.from({ length: n }, () => freshId(slide, used));
  const x0 = Math.round(size.width * 0.1);
  const w = Math.round(size.width * 0.8);
  const tabW = Math.min(360, Math.floor((w - (n - 1) * 16) / n));
  const y0 = Math.round(size.height * 0.22);
  const tabs = tabIds.map((id, i) => {
    const el = box(id, `탭 ${i + 1}`, { x: x0 + i * (tabW + 16), y: y0, w: tabW, h: 90 }, accent(0), "#ffffff", 36, true);
    el.interactions = [
      { trigger: "click", action: { type: "show", targets: [panelIds[i]] } },
      { trigger: "click", action: { type: "hide", targets: panelIds.filter((_, k) => k !== i) } },
      { trigger: "click", action: { type: "play", target: panelIds[i], preset: "fade-in" } },
    ];
    return el;
  });
  const panels = panelIds.map((id, i) => {
    const el = box(id, `탭 ${i + 1} 내용을 여기에 쓰세요.`, { x: x0, y: y0 + 110, w, h: Math.round(size.height * 0.5) }, "#f3f4f6", "#111827", 36, false);
    el.startHidden = i > 0;
    return el;
  });
  await insertAll([...tabs, ...panels]);
}

/** 퀴즈: 질문과 보기 3개. 정답을 누르면 "정답" 표시, 틀리면 "다시" 표시와 흔들기 */
export async function insertQuiz() {
  const slide = currentSlide();
  const size = editor().doc?.meta.size ?? { width: 1920, height: 1080 };
  if (!slide) return;
  const used = new Set<Id>();
  const [qId, a, b, c, okId, noId] = Array.from({ length: 6 }, () => freshId(slide, used));
  const x0 = Math.round(size.width * 0.1);
  const w = Math.round(size.width * 0.8);
  const y0 = Math.round(size.height * 0.15);
  const question = box(qId, "질문을 입력하세요?", { x: x0, y: y0, w, h: 120 }, null, "#111827", 56, false);
  const choices = [a, b, c].map((id, i) => {
    const right = i === 0;
    const el = box(
      id,
      `${"ABC"[i]}. 보기 ${i + 1}${right ? " (정답)" : ""}`,
      { x: x0, y: y0 + 160 + i * 120, w: Math.round(w * 0.6), h: 96 },
      accent(0),
      "#ffffff",
      36,
      true,
    );
    el.interactions = right
      ? [
          { trigger: "click", action: { type: "show", targets: [okId] } },
          { trigger: "click", action: { type: "hide", targets: [noId] } },
          { trigger: "click", action: { type: "play", target: okId, preset: "zoom-in" } },
        ]
      : [
          { trigger: "click", action: { type: "show", targets: [noId] } },
          { trigger: "click", action: { type: "hide", targets: [okId] } },
          { trigger: "click", action: { type: "play", target: id, preset: "shake" } },
        ];
    return el;
  });
  const fbX = x0 + Math.round(w * 0.65);
  const ok = box(okId, "정답입니다!", { x: fbX, y: y0 + 160, w: Math.round(w * 0.35), h: 120 }, "#16a34a", "#ffffff", 40, true);
  const no = box(noId, "다시 생각해 보세요", { x: fbX, y: y0 + 160, w: Math.round(w * 0.35), h: 120 }, "#dc2626", "#ffffff", 36, true);
  ok.startHidden = true;
  no.startHidden = true;
  await insertAll([question, ...choices, ok, no]);
}

import { useState } from "react";
import { elementLabel } from "../../animation/sequence.ts";
import { batch } from "../../editor/actions.ts";
import { normalizeLink } from "../../editor/insert.ts";
import { editor, useEditor } from "../../editor/store.ts";
import type { Element, Interaction, InteractionAction, InteractionTrigger, Slide } from "../../model.ts";
import { MenuHeader } from "../components.tsx";

/**
 * 동작 설정 (파워포인트의 "실행"): 개체를 누르거나 마우스를 올리면 다음·이전·특정 슬라이드로 가거나 웹 주소를 연다.
 * 슬라이드 쇼와 내보낸 HTML 에서 동작한다. 인터랙션 창(프론트엔드 모드)의 보이기·효과·스크립트 동작은 그대로 둔다.
 */
type Kind = "none" | "next" | "prev" | "slide" | "url";

const KINDS: { value: Kind; label: string }[] = [
  { value: "none", label: "없음" },
  { value: "next", label: "다음 슬라이드" },
  { value: "prev", label: "이전 슬라이드" },
  { value: "slide", label: "특정 슬라이드" },
  { value: "url", label: "웹 주소 (URL)" },
];

/** 이 창이 다루는 동작 (슬라이드 이동·링크) */
const isNav = (a: InteractionAction) => a.type === "nextSlide" || a.type === "prevSlide" || a.type === "goToSlide" || a.type === "openLink";

function current(el: Element | undefined): { trigger: InteractionTrigger; kind: Kind; slideId: string; url: string } {
  const it = el?.interactions?.find((i) => isNav(i.action));
  const a = it?.action;
  return {
    trigger: it?.trigger ?? "click",
    kind: !a ? "none" : a.type === "nextSlide" ? "next" : a.type === "prevSlide" ? "prev" : a.type === "goToSlide" ? "slide" : "url",
    slideId: a?.type === "goToSlide" ? a.slideId : "",
    url: a?.type === "openLink" ? a.url : "",
  };
}

const slideTitle = (s: Slide, k: number) => `${k + 1}. ${s.elements.map(elementLabel)[0] ?? "슬라이드"}`;

export function ActionForm({ elements, onDone }: { elements: Element[]; onDone: () => void }) {
  const slides = useEditor((s) => s.doc?.slides ?? []);
  const init = current(elements[0]);
  const [trigger, setTrigger] = useState<InteractionTrigger>(init.trigger);
  const [kind, setKind] = useState<Kind>(init.kind);
  const [slideId, setSlideId] = useState(init.slideId || slides[0]?.id || "");
  const [url, setUrl] = useState(init.url);
  const [err, setErr] = useState<string | null>(null);

  const submit = async () => {
    let action: InteractionAction | null = null;
    if (kind === "next") action = { type: "nextSlide" };
    else if (kind === "prev") action = { type: "prevSlide" };
    else if (kind === "slide") {
      if (!slides.some((s) => s.id === slideId)) return setErr("갈 슬라이드를 고르세요");
      action = { type: "goToSlide", slideId };
    } else if (kind === "url") {
      const link = normalizeLink(url);
      if (!link) return setErr("http(s):// 주소나 mailto: 주소만 쓸 수 있습니다");
      action = { type: "openLink", url: link };
    }
    const cmds = elements.map((el) => {
      const kept: Interaction[] = (el.interactions ?? []).filter((i) => !isNav(i.action));
      const interactions = action ? [{ trigger, action }, ...kept] : kept;
      return { type: "setInteractions" as const, elementId: el.id, interactions, startHidden: !!el.startHidden };
    });
    if (await editor().apply(batch(cmds))) onDone();
    else setErr(editor().error ?? "저장하지 못했어요");
  };

  return (
    <form
      className="ins-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <MenuHeader>동작 설정</MenuHeader>
      <div className="ins-row" role="radiogroup" aria-label="언제">
        {(["click", "hover"] as const).map((t) => (
          <label key={t}>
            <input type="radio" name="sf-action-trigger" checked={trigger === t} onChange={() => setTrigger(t)} /> {t === "click" ? "마우스를 클릭할 때" : "마우스를 올릴 때"}
          </label>
        ))}
      </div>
      <select
        className="ins-text ins-wide"
        aria-label="할 일"
        value={kind}
        onChange={(e) => {
          setKind(e.target.value as Kind);
          setErr(null);
        }}
      >
        {KINDS.map((k) => (
          <option key={k.value} value={k.value}>
            {k.label}
          </option>
        ))}
      </select>
      {kind === "slide" && (
        <select className="ins-text ins-wide" aria-label="갈 슬라이드" value={slideId} onChange={(e) => setSlideId(e.target.value)}>
          {slides.map((s, k) => (
            <option key={s.id} value={s.id} disabled={s.hidden}>
              {slideTitle(s, k)}
              {s.hidden ? " (숨김)" : ""}
            </option>
          ))}
        </select>
      )}
      {kind === "url" && (
        <input
          className="ins-text ins-wide"
          autoFocus
          placeholder="https://example.com"
          value={url}
          onChange={(e) => {
            setUrl(e.target.value);
            setErr(null);
          }}
        />
      )}
      {err && <div className="ins-error">{err}</div>}
      <span className="ins-hint" style={{ fontWeight: 400, fontSize: 12 }}>
        슬라이드 쇼와 내보낸 HTML 에서 동작합니다.
      </span>
      <div className="ins-row">
        <button type="submit" className="ins-btn is-primary">
          적용
        </button>
      </div>
    </form>
  );
}

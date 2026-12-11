import { useEffect, useRef, useState } from "react";
import { api, hasBackend } from "../ipc.ts";
import { listenPresenter, toPresenter, type AudienceMsg } from "./audience.ts";
import { SlideFlow, type Deck } from "./runtime.ts";

/**
 * 두 번째 모니터의 청중 창 (index.html#audience). 발표자 창이 보내는 상태를 따라 그리기만 한다:
 * 자동 넘김·소리는 발표자 창 몫이고, 잉크·레이저·검은 화면은 발표자 창 도구의 기록을 그대로 반영한다.
 */
export function AudienceShow() {
  const hostRef = useRef<HTMLDivElement>(null);
  const [css, setCss] = useState("");
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    document.title = "SlideFlow 슬라이드 쇼";
    const host = hostRef.current;
    if (!host || !hasBackend) return;
    let disposed = false;
    let deck: Deck | null = null;
    let unlisten: (() => void) | null = null;

    const onMsg = (m: AudienceMsg) => {
      if (!deck) return;
      if (m.type === "end") return setEnded(m.on);
      if (m.type === "tool") return deck.tools?.apply(m.ev);
      setEnded(false);
      const st = deck.state();
      if (m.instant) deck.goTo(m.index, { instant: true, force: true, step: m.step });
      else if (st.index !== m.index) {
        // 앞으로 넘길 때는 그 슬라이드의 자동 단계도 이 창에서 재생, 뒤로 가면 끝난 상태로
        if (m.index < st.index || m.step > 1) deck.goTo(m.index, { step: m.step });
        else deck.goTo(m.index);
      } else if (m.step === st.step + 1) deck.next();
      else if (m.step !== st.step) deck.goTo(m.index, { instant: true, force: true, step: m.step });
    };

    Promise.all([api.runtimeCss(), api.renderShowDeck(), listenPresenter(onMsg)])
      .then(([runtimeCss, markup, un]) => {
        unlisten = un;
        if (disposed) return un();
        setCss(runtimeCss);
        host.innerHTML = markup;
        const root = host.querySelector<HTMLElement>(".sf-deck");
        if (!root) throw new Error("덱 마크업 없음");
        root.classList.add("sf-embedded");
        deck = SlideFlow.init(root, {
          keyboard: false,
          clickToAdvance: false,
          hash: false,
          autoAdvance: false,
          sound: false,
          tools: { mirror: true, toolbar: false },
        });
        toPresenter({ type: "ready" });
      })
      .catch((e) => setError(String(e)));

    // 청중 창에 초점이 가도 발표를 조종할 수 있게 키와 클릭을 발표자 창으로
    const onKey = (e: KeyboardEvent) => {
      e.preventDefault();
      toPresenter({ type: "key", key: e.key, ctrl: e.ctrlKey, shift: e.shiftKey, alt: e.altKey, meta: e.metaKey });
    };
    const onClick = (e: MouseEvent) => {
      if (e.button === 0) toPresenter({ type: "click" });
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("click", onClick);
    return () => {
      disposed = true;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("click", onClick);
      unlisten?.();
      deck?.destroy();
      host.innerHTML = "";
    };
  }, []);

  return (
    <div className="slideshow ss-runtime ss-audience">
      <div className="ss-stage">
        {css && <style>{css}</style>}
        <div ref={hostRef} className="ss-deck-host" />
        {ended && <div className="ss-end">슬라이드 쇼가 끝났습니다.</div>}
        {error && <div className="ss-end">{error}</div>}
      </div>
    </div>
  );
}

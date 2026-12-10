import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { ChevronLeft, ChevronRight, MonitorPlay, Pause, Play, RotateCcw, X } from "lucide-react";
import { editor, useEditor } from "../editor/store.ts";
import { api, hasBackend } from "../ipc.ts";
import type { Presentation } from "../model.ts";
import { SlideThumb } from "../shell/SlideThumb.tsx";
import { usePreview, type PreviewRequest } from "./preview.ts";
import { SlideFlow, stepLength, type Deck } from "./runtime.ts";
import { useShowPrefs } from "./showPrefs.ts";

/**
 * 슬라이드 쇼: 코어가 만든 덱 마크업(render_show_deck)을 번들된 MIT 런타임으로 재생한다
 * (전환·애니메이션·소리·자동 넘김·숨긴 슬라이드·반복이 내보낸 HTML 과 같게 동작).
 * 진입: editor().startShow("start" | "current") (F5 / Shift+F5), 종료: Esc
 * 발표자 보기: 현재 슬라이드 + 다음 슬라이드 + 노트 + 타이머 (쇼 창 안 분할 화면)
 */
export function SlideShow() {
  const show = useEditor((s) => s.show);
  const doc = useEditor((s) => s.doc);
  if (!show || !doc) return <PreviewOverlay />;
  return <ShowView key={show.startIndex} doc={doc} startIndex={show.startIndex} />;
}

/** 쇼에서 탐색하는 슬라이드 (런타임과 같은 규칙: 숨긴 슬라이드 제외, 모두 숨김이면 전부) */
function visibleSlides(doc: Presentation) {
  const v = doc.slides.filter((s) => !s.hidden);
  return v.length ? v : doc.slides;
}

function ShowView({ doc, startIndex }: { doc: Presentation; startIndex: number }) {
  const runtimeCss = useEditor((s) => s.runtimeCss);
  const html = useEditor((s) => s.slideHtml);
  const presenter = useShowPrefs((s) => s.presenter);
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<Deck | null>(null);
  const [index, setIndex] = useState(0);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const slides = visibleSlides(doc);
  const { width, height } = doc.meta.size;

  // 덱 마크업을 받아 런타임으로 시작
  useEffect(() => {
    let disposed = false;
    const host = hostRef.current;
    if (!host || !hasBackend) return;
    api
      .renderShowDeck()
      .then((markup) => {
        if (disposed) return;
        host.innerHTML = markup;
        const root = host.querySelector<HTMLElement>(".sf-deck");
        if (!root) throw new Error("덱 마크업 없음");
        root.classList.add("sf-embedded");
        root.addEventListener("sf:slidechange", (e) => {
          setIndex((e as CustomEvent<{ index: number }>).detail.index);
          setEnded(false);
        });
        root.addEventListener("sf:end", () => setEnded(true));
        const deck = SlideFlow.init(root, { keyboard: false, hash: false });
        deckRef.current = deck;
        // 시작 슬라이드: 숨긴 슬라이드면 그 뒤의 첫 보이는 슬라이드
        const vis = visibleSlides(doc);
        const wanted = doc.slides.slice(startIndex).find((s) => vis.includes(s)) ?? vis[vis.length - 1];
        const i = Math.max(0, vis.indexOf(wanted));
        deck.goTo(i, { instant: true, force: true });
        deck.goTo(i, { force: true }); // 자동 재생 단계를 처음부터
      })
      .catch((e) => setError(String(e)));
    return () => {
      disposed = true;
      deckRef.current?.destroy();
      deckRef.current = null;
      host.innerHTML = "";
    };
    // 쇼를 시작할 때 한 번만 (쇼 중에는 문서를 편집하지 않는다)
  }, []);

  // 전체 화면
  useLayoutEffect(() => {
    const el = rootRef.current;
    el?.focus();
    el?.requestFullscreen?.().catch(() => {});
    const onFs = () => !document.fullscreenElement && editor().endShow();
    // requestFullscreen 이 끝난 뒤부터 감시 (진입 전 이벤트 무시)
    const t = setTimeout(() => document.addEventListener("fullscreenchange", onFs), 500);
    return () => {
      clearTimeout(t);
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, []);

  // 발표자 보기 전환 시 덱 크기 다시 계산 (ResizeObserver 가 하지만 즉시)
  useEffect(() => deckRef.current?.layout(), [presenter]);

  const next = useCallback(() => {
    if (ended) return editor().endShow();
    deckRef.current?.next();
  }, [ended]);
  const prev = useCallback(() => {
    if (ended) return setEnded(false);
    deckRef.current?.prev();
  }, [ended]);

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    const k = e.key;
    if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"].includes(k)) next();
    else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"].includes(k)) prev();
    else if (k === "Home") deckRef.current?.first();
    else if (k === "End") deckRef.current?.last();
    else if (k === "Escape") editor().endShow();
    else if (k === "F5") editor().endShow();
    else return;
    e.preventDefault();
  };

  const stage = (
    <div className="ss-stage">
      {runtimeCss && <style>{runtimeCss}</style>}
      <div ref={hostRef} className="ss-deck-host" />
      {ended && (
        <div className="ss-end" onClick={() => editor().endShow()}>
          슬라이드 쇼가 끝났습니다. 클릭하면 끝냅니다.
        </div>
      )}
      {error && <div className="ss-end">{error}</div>}
    </div>
  );

  const cur = slides[index];
  const nextSlide = slides[index + 1] ?? (doc.show.loopUntilEsc ? slides[0] : undefined);

  return (
    <div
      ref={rootRef}
      className={`slideshow ss-runtime${presenter ? " is-presenter" : ""}`}
      tabIndex={0}
      onKeyDown={onKey}
      onContextMenu={(e) => {
        e.preventDefault();
        prev();
      }}
    >
      {presenter ? (
        <div className="ss-presenter">
          <div className="ss-pv-main">
            <div className="ss-pv-label">현재 슬라이드</div>
            {stage}
          </div>
          <div className="ss-pv-side">
            <PresenterTimer />
            <div className="ss-pv-label">다음 슬라이드</div>
            <div className="ss-pv-next">
              {nextSlide ? (
                <SlideThumb html={html[nextSlide.id] ?? ""} width={320} stageW={width} stageH={height} />
              ) : (
                <div className="ss-pv-none">쇼의 끝</div>
              )}
            </div>
            <div className="ss-pv-label">노트</div>
            <div className="ss-pv-notes">{cur?.notes || <span className="ss-pv-muted">노트 없음</span>}</div>
            <div className="ss-pv-nav">
              <button type="button" onClick={prev} title="이전">
                <ChevronLeft size={18} />
              </button>
              <span>
                슬라이드 {Math.min(index + 1, slides.length)} / {slides.length}
              </span>
              <button type="button" onClick={next} title="다음">
                <ChevronRight size={18} />
              </button>
              <button type="button" onClick={() => useShowPrefs.getState().setPresenter(false)} title="발표자 보기 끄기">
                <MonitorPlay size={18} />
              </button>
              <button type="button" onClick={() => editor().endShow()} title="쇼 마치기 (Esc)">
                <X size={18} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        stage
      )}
    </div>
  );
}

/** 발표자 보기 경과 시간 (일시 정지 / 다시 시작) */
function PresenterTimer() {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => setElapsed((v) => v + 1), 1000);
    return () => clearInterval(t);
  }, [running]);
  const mm = String(Math.floor(elapsed / 60)).padStart(2, "0");
  const ss = String(elapsed % 60).padStart(2, "0");
  return (
    <div className="ss-pv-timer">
      <span className="ss-pv-clock">
        {mm}:{ss}
      </span>
      <button type="button" onClick={() => setRunning((r) => !r)} title={running ? "일시 정지" : "계속"}>
        {running ? <Pause size={16} /> : <Play size={16} />}
      </button>
      <button type="button" onClick={() => setElapsed(0)} title="타이머 다시 시작">
        <RotateCcw size={16} />
      </button>
    </div>
  );
}

/* ---------- 캔버스 위 미리 보기 (전환 / 애니메이션 탭의 "미리 보기") ---------- */

function PreviewOverlay() {
  const preview = usePreview((s) => s.preview);
  if (!preview) return null;
  return <PreviewPlayer key={preview.key} req={preview} />;
}

function PreviewPlayer({ req }: { req: PreviewRequest }) {
  const doc = useEditor((s) => s.doc);
  const runtimeCss = useEditor((s) => s.runtimeCss);
  const hostRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);

  // 캔버스 스테이지 위치에 겹쳐 그린다
  useLayoutEffect(() => {
    const stageEl = document.querySelector(".canvas-stage");
    setRect(stageEl?.getBoundingClientRect() ?? null);
  }, []);

  useEffect(() => {
    const host = hostRef.current;
    if (!host || !doc || !rect) return;
    const { width, height } = doc.meta.size;
    host.innerHTML = `<div class="sf-deck sf-embedded" data-width="${width}" data-height="${height}" data-manual data-hash="false">${req.sections.join("")}</div>`;
    const root = host.firstElementChild as HTMLElement;
    const deck = SlideFlow.init(root, { keyboard: false, clickToAdvance: false, hash: false, autoAdvance: false });
    const timers: number[] = [];
    const close = () => usePreview.getState().close();
    const at = (ms: number, fn: () => void) => timers.push(window.setTimeout(fn, ms));

    const sections = Array.from(root.querySelectorAll(".sf-slide"));
    const last = sections[sections.length - 1];
    const steps = SlideFlow.buildSteps(last);
    let t = 0;
    if (req.kind === "transition") {
      deck.goTo(1);
      t = Number(last.getAttribute("data-transition-duration") ?? 500);
      if (steps[0]?.auto) t += stepLength(steps[0]);
    } else if (req.only !== undefined && req.only > 0) {
      // 클릭 n 만: 앞 단계는 끝난 상태로 두고 그 단계를 재생
      const auto = steps[0]?.auto ? 1 : 0;
      deck.goTo(0, { instant: true, force: true, step: auto + req.only - 1 });
      const step = steps[auto + req.only - 1];
      at(300, () => deck.next());
      t = 300 + (step ? stepLength(step) : 0);
    } else if (req.only === 0) {
      deck.goTo(0, { force: true });
      if (steps[0]?.auto) t = stepLength(steps[0]);
    } else {
      deck.goTo(0, { force: true });
      if (steps[0]?.auto) t = stepLength(steps[0]);
      for (const step of steps.slice(steps[0]?.auto ? 1 : 0)) {
        at(t + 150, () => deck.next());
        t += stepLength(step) + 150;
      }
    }
    at(t + 600, close);
    return () => {
      timers.forEach(clearTimeout);
      deck.destroy();
      host.innerHTML = "";
    };
  }, [doc, rect, req]);

  if (!rect) return null;
  return (
    <div
      className="ss-preview"
      style={{ left: rect.left, top: rect.top, width: rect.width, height: rect.height }}
      onClick={() => usePreview.getState().close()}
      title="클릭하면 미리 보기를 닫습니다"
    >
      {runtimeCss && <style>{runtimeCss}</style>}
      <div ref={hostRef} className="ss-deck-host" />
    </div>
  );
}

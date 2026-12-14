import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AArrowDown, AArrowUp, Captions, ChevronLeft, ChevronRight, LayoutGrid, MonitorPlay, Pause, Play, RotateCcw, X } from "lucide-react";
import { ask } from "@tauri-apps/plugin-dialog";
import { editor, useEditor } from "../editor/store.ts";
import { strokeElement } from "../ink/geometry.ts";
import { api, hasBackend } from "../ipc.ts";
import type { Command, Id, Presentation } from "../model.ts";
import { SlideThumb } from "../shell/SlideThumb.tsx";
import { openAudience, type AudienceLink, type AudienceMsg } from "./audience.ts";
import { LiveCaptions } from "./LiveCaptions.tsx";
import { usePreview, type PreviewRequest } from "./preview.ts";
import { SlideFlow, stepLength, type Deck, type ToolEvent, type ToolInk } from "./runtime.ts";
import { resolveShowSlides } from "./showConfig.ts";
import { NOTES_MAX, NOTES_MIN, useShowPrefs } from "./showPrefs.ts";
import { RehearsalBar, useRehearse } from "./Rehearsal.tsx";
import { RecordBar, useShowRecord } from "./ShowRecorder.tsx";

/**
 * 슬라이드 쇼: 코어가 만든 덱 마크업(render_show_deck)을 번들된 MIT 런타임으로 재생한다
 * (전환·애니메이션·소리·자동 넘김·숨긴 슬라이드·반복이 내보낸 HTML 과 같게 동작).
 * 진입: editor().startShow("start" | "current") (F5 / Shift+F5), 종료: Esc
 * 발표자 보기: 현재 슬라이드 + 다음 슬라이드 + 노트(글자 크기) + 타이머·시각 (쇼 창 안 분할 화면).
 * 모니터가 둘이면 쇼는 다른 모니터의 청중 창(audience.ts)에 띄우고 이 창은 발표자 보기가 된다.
 * 발표 도구(레이저·펜·검은 화면·모든 슬라이드 보기)는 런타임의 slideflow-tools.js 를 그대로 쓴다.
 */
export function SlideShow() {
  const show = useEditor((s) => s.show);
  const doc = useEditor((s) => s.doc);
  if (!show || !doc) return <PreviewOverlay />;
  return <ShowView key={`${show.startIndex}:${show.customShowId ?? ""}`} doc={doc} startIndex={show.startIndex} customShowId={show.customShowId} />;
}

function ShowView({ doc, startIndex, customShowId }: { doc: Presentation; startIndex: number; customShowId?: Id }) {
  const runtimeCss = useEditor((s) => s.runtimeCss);
  const html = useEditor((s) => s.slideHtml);
  const presenterPref = useShowPrefs((s) => s.presenter);
  const notesSize = useShowPrefs((s) => s.notesSize);
  const captions = useShowPrefs((s) => s.captions);
  const captionLang = useShowPrefs((s) => s.captionLang);
  const captionPos = useShowPrefs((s) => s.captionPos);
  const rootRef = useRef<HTMLDivElement>(null);
  const hostRef = useRef<HTMLDivElement>(null);
  const deckRef = useRef<Deck | null>(null);
  const linkRef = useRef<AudienceLink | null>(null);
  const [index, setIndex] = useState(0);
  const [ended, setEnded] = useState(false);
  const [error, setError] = useState<string | null>(null);
  /** 두 번째 모니터에 청중 창이 떠 있음 (이 창은 발표자 보기) */
  const [second, setSecond] = useState(false);
  const [idle, setIdle] = useState(false);
  const isKiosk = doc.show.kind === "kiosk";
  const isWindow = doc.show.kind === "window";
  const presenter = presenterPref || second;
  const rehearsing = useRehearse((s) => s.active);
  const recording = useShowRecord((s) => s.active);

  const slides = resolveShowSlides(doc, customShowId);
  const { width, height } = doc.meta.size;

  const endedRef = useRef(ended);
  endedRef.current = ended;
  const next = useCallback(() => {
    if (endedRef.current) return editor().endShow();
    deckRef.current?.next();
  }, []);
  const prev = useCallback(() => {
    if (endedRef.current) return setEnded(false);
    deckRef.current?.prev();
  }, []);

  /** 쇼 키 처리 (이 창과 청중 창에서 누른 키). 처리했으면 true */
  const handleKey = useCallback(
    (e: KeyboardEvent) => {
      const deck = deckRef.current;
      // 발표 도구 단축키 (레이저·펜·검은 화면·모든 슬라이드 보기·번호 이동 …) 가 먼저
      if (deck?.tools?.handleKey(e)) return true;
      if (e.ctrlKey || e.metaKey || e.altKey) return false;
      const k = e.key;
      if (k === "Escape" || k === "F5") {
        editor().endShow();
        return true;
      }
      if (isKiosk) return false;
      if (["ArrowRight", "ArrowDown", "PageDown", " ", "Enter", "n", "N"].includes(k)) next();
      else if (["ArrowLeft", "ArrowUp", "PageUp", "Backspace", "p", "P"].includes(k)) prev();
      else if (k === "Home") deck?.first();
      else if (k === "End") deck?.last();
      else return false;
      return true;
    },
    [isKiosk, next, prev],
  );
  const handleKeyRef = useRef(handleKey);
  handleKeyRef.current = handleKey;

  // 덱 마크업을 받아 런타임으로 시작
  useEffect(() => {
    let disposed = false;
    const host = hostRef.current;
    if (!host || !hasBackend) return;
    const send = (m: AudienceMsg) => linkRef.current?.send(m);
    const syncNow = (instant: boolean) => {
      const st = deckRef.current?.state();
      if (st) send({ type: "sync", index: st.index, step: st.step, instant });
    };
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
          syncNow(false);
        });
        root.addEventListener("sf:step", () => syncNow(false));
        root.addEventListener("sf:tool", (e) => send({ type: "tool", ev: (e as CustomEvent<ToolEvent>).detail }));
        root.addEventListener("sf:end", () => setEnded(true));
        if (customShowId) {
          root.setAttribute("data-slide-order", slides.map((s) => s.id).join(","));
        }
        // 이 창은 에디터 안이라 발표자 보기 창(S) 대신 앱의 발표자 보기를 쓴다
        const deck = SlideFlow.init(root, {
          keyboard: false,
          hash: false,
          autoAdvance: !useRehearse.getState().active && !useShowRecord.getState().active && doc.show.useTimings !== false,
          tools: { speakerView: false },
        });
        deckRef.current = deck;
        const wanted = customShowId ? slides[0] : (doc.slides.slice(startIndex).find((s) => slides.includes(s)) ?? slides[slides.length - 1]);
        const i = Math.max(0, slides.indexOf(wanted));
        deck.goTo(i, { instant: true, force: true });
        deck.goTo(i, { force: true }); // 자동 재생 단계를 처음부터

        if (useShowPrefs.getState().secondScreen) {
          openAudience(
            (m) => {
              if (m.type === "ready") {
                syncNow(true);
                send({ type: "end", on: endedRef.current });
              } else if (m.type === "click") next();
              else handleKeyRef.current(new KeyboardEvent("keydown", { key: m.key, ctrlKey: m.ctrl, shiftKey: m.shift, altKey: m.alt, metaKey: m.meta }));
            },
            () => {
              linkRef.current = null;
              setSecond(false);
            },
          )
            .then((link) => {
              if (!link) return;
              if (disposed) return link.close();
              linkRef.current = link;
              setSecond(true);
              // 소리는 청중 창에서: 이 창의 비디오·오디오는 소리를 끈다
              root.querySelectorAll<HTMLMediaElement>("video, audio").forEach((m) => (m.muted = true));
            })
            .catch((e) => console.warn("[SlideFlow] 두 번째 모니터 쇼 창을 열지 못함", e));
        }
      })
      .catch((e) => setError(String(e)));
    return () => {
      disposed = true;
      linkRef.current?.close();
      linkRef.current = null;
      const ink = deckRef.current?.tools?.ink() ?? [];
      deckRef.current?.destroy();
      deckRef.current = null;
      host.innerHTML = "";
      if (ink.length) void keepInk(ink);
    };
    // 쇼를 시작할 때 한 번만 (쇼 중에는 문서를 편집하지 않는다)
  }, []);

  useEffect(() => linkRef.current?.send({ type: "end", on: ended }), [ended]);

  // 전체 화면 (웹 창 형식이 아닐 때만)
  useLayoutEffect(() => {
    const el = rootRef.current;
    el?.focus();
    if (isWindow) return;
    el?.requestFullscreen?.().catch(() => {});
    const onFs = () => !document.fullscreenElement && editor().endShow();
    // requestFullscreen 이 끝난 뒤부터 감시 (진입 전 이벤트 무시)
    const t = setTimeout(() => document.addEventListener("fullscreenchange", onFs), 500);
    return () => {
      clearTimeout(t);
      document.removeEventListener("fullscreenchange", onFs);
      if (document.fullscreenElement) document.exitFullscreen().catch(() => {});
    };
  }, [isWindow]);

  // 마우스를 3초 움직이지 않으면 포인터를 숨긴다 (도구를 쓰는 중이면 그대로)
  useEffect(() => {
    let t = 0;
    const wake = () => {
      setIdle(false);
      clearTimeout(t);
      t = window.setTimeout(() => setIdle(true), 3000);
    };
    wake();
    const el = rootRef.current;
    el?.addEventListener("pointermove", wake);
    return () => {
      clearTimeout(t);
      el?.removeEventListener("pointermove", wake);
    };
  }, []);

  // 발표자 보기 전환 시 덱 크기 다시 계산 (ResizeObserver 가 하지만 즉시)
  useEffect(() => deckRef.current?.layout(), [presenter]);

  const onKey = (e: React.KeyboardEvent) => {
    e.stopPropagation();
    if (handleKey(e.nativeEvent)) e.preventDefault();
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
      {rehearsing && <RehearsalBar slideId={slides[index]?.id} ended={ended} onNext={next} />}
      {recording && <RecordBar slideId={slides[index]?.id} ended={ended} onNext={next} />}
    </div>
  );

  const cur = slides[index];
  const nextSlide = slides[index + 1] ?? (doc.show.loopUntilEsc ? slides[0] : undefined);
  const setNotes = useShowPrefs.getState().setNotesSize;

  return (
    <div
      ref={rootRef}
      className={`slideshow ss-runtime${presenter ? " is-presenter" : ""}${idle ? " is-idle" : ""}`}
      tabIndex={0}
      onKeyDown={onKey}
      onContextMenu={(e) => {
        e.preventDefault();
        if (!isKiosk) prev();
      }}
    >
      {presenter ? (
        <div className="ss-presenter">
          <div className="ss-pv-main">
            <div className="ss-pv-label">{second ? "현재 슬라이드 (두 번째 모니터에 표시 중)" : "현재 슬라이드"}</div>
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
            <div className="ss-pv-label ss-pv-notes-head">
              <span>노트</span>
              <button type="button" onClick={() => setNotes(notesSize - 2)} title="노트 글자 작게" disabled={notesSize <= NOTES_MIN}>
                <AArrowDown size={16} />
              </button>
              <button type="button" onClick={() => setNotes(notesSize + 2)} title="노트 글자 크게" disabled={notesSize >= NOTES_MAX}>
                <AArrowUp size={16} />
              </button>
            </div>
            <div className="ss-pv-notes" style={{ fontSize: notesSize }}>
              {cur?.notes || <span className="ss-pv-muted">노트 없음</span>}
            </div>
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
              <button type="button" onClick={() => useShowPrefs.getState().setCaptions(!captions)} title="실시간 자막 켜기/끄기">
                <Captions size={18} />
              </button>
              <button type="button" onClick={() => deckRef.current?.tools?.openOverview()} title="모든 슬라이드 보기 (G)">
                <LayoutGrid size={18} />
              </button>
              {!second && (
                <button type="button" onClick={() => useShowPrefs.getState().setPresenter(false)} title="발표자 보기 끄기">
                  <MonitorPlay size={18} />
                </button>
              )}
              <button type="button" onClick={() => editor().endShow()} title="쇼 마치기 (Esc)">
                <X size={18} />
              </button>
            </div>
          </div>
        </div>
      ) : (
        stage
      )}
      <LiveCaptions active={captions} lang={captionLang} pos={captionPos} onClose={() => useShowPrefs.getState().setCaptions(false)} />
    </div>
  );
}

/** 쇼에서 그린 잉크를 남길지 묻고, 남기면 슬라이드마다 잉크 개체로 넣는다 (한 번에 실행 취소) */
async function keepInk(ink: ToolInk[]) {
  const doc = editor().doc;
  if (!doc) return;
  const count = ink.reduce((n, s) => n + s.strokes.length, 0);
  const keep = await ask(`쇼 중에 그린 잉크 주석 ${count}개를 슬라이드에 남길까요?`, {
    title: "SlideFlow",
    kind: "info",
    okLabel: "유지",
    cancelLabel: "삭제",
  });
  if (!keep) return;
  const commands: Command[] = [];
  for (const s of ink) {
    if (!s.slideId || !doc.slides.some((x) => x.id === s.slideId)) continue;
    for (const st of s.strokes) {
      if (!st.points.length) continue;
      const hl = st.tool === "highlighter";
      const el = strokeElement(st.points, { color: st.color, width: st.width, opacity: hl ? 0.45 : 1, highlighter: hl });
      commands.push({ type: "insertElement", slideId: s.slideId, element: { ...el, id: "" } } as Command);
    }
  }
  if (commands.length) await editor().apply(commands.length === 1 ? commands[0] : { type: "batch", commands });
}

/** 발표자 보기 경과 시간 (일시 정지 / 다시 시작) 과 현재 시각 */
function PresenterTimer() {
  const [elapsed, setElapsed] = useState(0);
  const [running, setRunning] = useState(true);
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const t = setInterval(() => {
      setNow(new Date());
      if (running) setElapsed((v) => v + 1);
    }, 1000);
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
      <span className="ss-pv-now" title="현재 시각">
        {now.toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })}
      </span>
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
    const deck = SlideFlow.init(root, { keyboard: false, clickToAdvance: false, hash: false, autoAdvance: false, tools: false });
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

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { invoke } from "@tauri-apps/api/core";
import { Bookmark, Pause, Play, Trash2, X } from "lucide-react";
import { hasBackend } from "../ipc.ts";
import type { MediaBookmark } from "../model.ts";
import { editor, useEditor } from "../editor/store.ts";
import { addBookmark, clampTrim, fmtTime, parseTime, type MediaElement } from "../editor/media.ts";
import "./media.css";

/** 에셋 바이트를 blob URL 로 (창을 닫으면 해제) */
function useAssetUrl(assetId: string) {
  const mime = useEditor((s) => s.doc?.assets.find((a) => a.id === assetId)?.mime);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!hasBackend) return;
    let made: string | null = null;
    let alive = true;
    invoke<ArrayBuffer>("get_asset", { assetId }).then(
      (buf) => {
        if (!alive) return;
        made = URL.createObjectURL(new Blob([buf], { type: mime ?? "" }));
        setUrl(made);
      },
      (e) => editor().setError(String(e)),
    );
    return () => {
      alive = false;
      if (made) URL.revokeObjectURL(made);
    };
  }, [assetId, mime]);
  return url;
}

/** 시간 입력칸: "분:초.백분의" 로 보이고, 놓거나 Enter 면 읽는다 */
function TimeField({ label, ms, onCommit }: { label: string; ms: number; onCommit: (ms: number) => void }) {
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const v = draft === null ? null : parseTime(draft);
    if (v !== null) onCommit(v);
    setDraft(null);
  };
  return (
    <label className="me-time">
      <span>{label}</span>
      <input
        className="ins-text"
        value={draft ?? fmtTime(ms)}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => e.key === "Enter" && commit()}
      />
    </label>
  );
}

/**
 * 미디어 편집 창: 트리밍(시작·끝 손잡이)과 책갈피 (추가·이름·삭제).
 * 확인을 누르면 setContent 한 번으로 저장 (Undo 1단계).
 */
export function MediaEditDialog({ el, title, onClose }: { el: MediaElement; title: string; onClose: () => void }) {
  const media = el.content.media;
  const url = useAssetUrl(el.content.assetId);
  const ref = useRef<HTMLVideoElement & HTMLAudioElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const [dur, setDur] = useState(0);
  const [start, setStart] = useState(media.trimStartMs ?? 0);
  const [end, setEnd] = useState<number | null>(media.trimEndMs ?? null);
  const [now, setNow] = useState(media.trimStartMs ?? 0);
  const [playing, setPlaying] = useState(false);
  const [marks, setMarks] = useState<MediaBookmark[]>(media.bookmarks ?? []);
  const [picked, setPicked] = useState<string | null>(null);
  const endMs = end ?? dur;

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  // 재생 중: 트리밍 끝에 닿으면 멈추고, 재생 위치를 따라간다
  useEffect(() => {
    const m = ref.current;
    if (!m || !playing) return;
    let raf = 0;
    const tick = () => {
      const t = m.currentTime * 1000;
      if (t >= endMs) {
        m.pause();
        m.currentTime = endMs / 1000;
        setNow(endMs);
        setPlaying(false);
        return;
      }
      setNow(t);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, endMs]);

  /**
   * 메타데이터를 읽으면 길이를 잡는다. 녹화로 만든 webm 은 길이가 없으므로(Infinity)
   * 끝으로 한 번 찾아가 길이를 알아낸 뒤 원래 자리로 돌아온다.
   */
  const loaded = (m: HTMLMediaElement) => {
    const back = () => {
      setDur(m.duration * 1000);
      m.currentTime = now / 1000;
    };
    if (Number.isFinite(m.duration)) return back();
    const onChange = () => {
      if (!Number.isFinite(m.duration)) return;
      m.removeEventListener("durationchange", onChange);
      back();
    };
    m.addEventListener("durationchange", onChange);
    m.currentTime = 1e7;
  };
  const seek = (ms: number) => {
    const t = Math.max(0, Math.min(dur || ms, ms));
    setNow(t);
    if (ref.current) ref.current.currentTime = t / 1000;
  };
  const togglePlay = () => {
    const m = ref.current;
    if (!m) return;
    if (playing) {
      m.pause();
      setPlaying(false);
      return;
    }
    if (now < start || now >= endMs - 50) seek(start);
    void m.play().then(
      () => setPlaying(true),
      () => setPlaying(false),
    );
  };

  /** 트랙 위 x → ms */
  const msAt = (clientX: number) => {
    const r = track.current?.getBoundingClientRect();
    if (!r || !dur) return 0;
    return Math.max(0, Math.min(dur, ((clientX - r.left) / r.width) * dur));
  };
  /** 손잡이·재생 위치 끌기 */
  const drag = (what: "start" | "end" | "head") => (e: React.PointerEvent) => {
    if (e.button !== 0 || !dur) return;
    e.preventDefault();
    e.stopPropagation();
    const move = (x: number) => {
      const t = msAt(x);
      if (what === "start") setStart(Math.min(t, endMs - 100));
      else if (what === "end") setEnd(Math.max(t, start + 100));
      else seek(t);
    };
    move(e.clientX);
    const onMove = (ev: PointerEvent) => move(ev.clientX);
    const onUp = () => {
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
    };
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
  };

  const pct = (ms: number) => `${dur ? (ms / dur) * 100 : 0}%`;
  const save = async () => {
    const trim = dur ? clampTrim(start, endMs, dur) : { trimStartMs: start || undefined, trimEndMs: end ?? undefined };
    await editor().apply({
      type: "setContent",
      elementId: el.id,
      content: { ...el.content, media: { ...media, ...trim, bookmarks: marks.length ? marks : undefined } },
    });
    onClose();
  };
  const pickedMark = marks.find((b) => b.id === picked);

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal me-dialog" role="dialog" aria-label={title}>
        <div className="ins-modal-title">
          <span>{title}</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <div className={`me-player${el.content.type === "audio" ? " is-audio" : ""}`}>
            {url ? (
              el.content.type === "video" ? (
                <video
                  ref={ref}
                  src={url}
                  playsInline
                  onLoadedMetadata={(e) => loaded(e.currentTarget)}
                  onPause={() => setPlaying(false)}
                />
              ) : (
                <audio
                  ref={ref}
                  src={url}
                  onLoadedMetadata={(e) => loaded(e.currentTarget)}
                  onPause={() => setPlaying(false)}
                />
              )
            ) : (
              <span className="ins-muted">{hasBackend ? "불러오는 중…" : "데스크톱 앱에서만 미리 볼 수 있습니다"}</span>
            )}
            {el.content.type === "audio" && url && <span className="me-audio-time">{fmtTime(now)}</span>}
          </div>

          <div className="me-track" ref={track} onPointerDown={drag("head")} title="눌러서 재생 위치 옮기기">
            <div className="me-range" style={{ left: pct(start), width: `calc(${pct(endMs)} - ${pct(start)})` }} />
            {marks.map((b) => (
              <button
                key={b.id}
                type="button"
                className={`me-mark${picked === b.id ? " is-picked" : ""}`}
                style={{ left: pct(b.timeMs) }}
                title={`${b.name} (${fmtTime(b.timeMs)})`}
                onPointerDown={(e) => {
                  e.stopPropagation();
                  setPicked(b.id);
                  seek(b.timeMs);
                }}
              />
            ))}
            <div className="me-head" style={{ left: pct(now) }} />
            <div className="me-handle is-start" style={{ left: pct(start) }} title="시작 지점" onPointerDown={drag("start")} />
            <div className="me-handle is-end" style={{ left: pct(endMs) }} title="종료 지점" onPointerDown={drag("end")} />
          </div>

          <div className="me-controls">
            <button type="button" className="ins-btn" disabled={!url} onClick={togglePlay} title={playing ? "일시 중지" : "트리밍 구간 재생"}>
              {playing ? <Pause size={14} /> : <Play size={14} />}
            </button>
            <span className="me-now">
              {fmtTime(now)} / {fmtTime(dur)}
            </span>
            <span className="me-spacer" />
            <button
              type="button"
              className="ins-btn"
              disabled={!dur}
              onClick={() => {
                const next = addBookmark(marks, now);
                setMarks(next);
                setPicked(next.find((b) => Math.abs(b.timeMs - now) < 50)?.id ?? null);
              }}
            >
              <Bookmark size={14} /> 책갈피 추가
            </button>
            <button
              type="button"
              className="ins-btn"
              disabled={!pickedMark}
              onClick={() => {
                setMarks(marks.filter((b) => b.id !== picked));
                setPicked(null);
              }}
            >
              <Trash2 size={14} /> 책갈피 제거
            </button>
          </div>

          <div className="me-times">
            <TimeField label="시작 시간" ms={start} onCommit={(v) => setStart(Math.max(0, Math.min(v, endMs - 100)))} />
            <TimeField label="종료 시간" ms={endMs} onCommit={(v) => setEnd(Math.max(start + 100, dur ? Math.min(v, dur) : v))} />
          </div>

          {marks.length > 0 && (
            <ul className="me-marks">
              {marks.map((b) => (
                <li key={b.id} className={picked === b.id ? "is-picked" : undefined}>
                  <button type="button" className="me-mark-time" onClick={() => {
                      setPicked(b.id);
                      seek(b.timeMs);
                    }}>
                    {fmtTime(b.timeMs)}
                  </button>
                  <input
                    className="ins-text"
                    value={b.name}
                    maxLength={200}
                    aria-label="책갈피 이름"
                    onChange={(e) => setMarks(marks.map((x) => (x.id === b.id ? { ...x, name: e.target.value } : x)))}
                  />
                </li>
              ))}
            </ul>
          )}
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" onClick={() => void save()}>
            확인
          </button>
          <button type="button" className="ins-btn" onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

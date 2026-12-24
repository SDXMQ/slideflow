import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  Bookmark,
  BookmarkPlus,
  EyeOff,
  Layers,
  Pause,
  Play,
  PlayCircle,
  Repeat,
  RotateCcw,
  Scissors,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from "lucide-react";
import { customElementName } from "../../editor/elementName.ts";
import { setMediaOptions } from "../../editor/insert.ts";
import { addMediaBookmark, formatTimeMs, parseTimeMs, removeMediaBookmark } from "../../editor/mediaTimeline.ts";
import { selectedObject, useSelectedObject } from "../../editor/objects.ts";
import { currentSlide, useEditor } from "../../editor/store.ts";
import type { MediaBookmark, MediaOptions, MediaStart } from "../../model.ts";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup, RibbonNumber, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const START_LABELS: Record<MediaStart, string> = {
  auto: "자동 실행",
  "on-click": "클릭할 때",
  "in-sequence": "클릭 시퀀스",
};

const VOLUME_PRESETS = [
  { label: "최대 (100%)", value: 1 },
  { label: "높음 (80%)", value: 0.8 },
  { label: "중간 (50%)", value: 0.5 },
  { label: "낮음 (20%)", value: 0.2 },
];

/** 캔버스에 그려진 미디어 요소. 왼쪽 축소판에도 같은 요소가 있으므로 캔버스 안에서만 찾는다 */
function findMediaNode(elementId: string): HTMLMediaElement | null {
  const el = `.canvas-stage .slide-render [data-el-id="${CSS.escape(elementId)}"]`;
  return document.querySelector<HTMLMediaElement>(`${el} video, ${el} audio`);
}

function TrimDialog({
  title,
  media,
  durationMs,
  previewSrc,
  onClose,
}: {
  title: string;
  media: MediaOptions;
  durationMs: number;
  /** 비디오면 자를 지점의 화면을 보여 줄 주소 */
  previewSrc?: string;
  onClose: () => void;
}) {
  // 길이를 아직 모르면 넉넉히 잡는다
  const maxMs = durationMs || Math.max(media.trimEndMs ?? 0, (media.trimStartMs ?? 0) + 1000, 10_000);
  const previewRef = useRef<HTMLVideoElement>(null);
  const seek = (ms: number | null) => {
    if (previewRef.current && ms !== null) previewRef.current.currentTime = ms / 1000;
  };
  const [startText, setStartText] = useState(() => formatTimeMs(media.trimStartMs ?? 0));
  const [endText, setEndText] = useState(() => formatTimeMs(media.trimEndMs ?? (durationMs || maxMs)));
  const [err, setErr] = useState("");

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const parsedStart = parseTimeMs(startText);
  const parsedEnd = parseTimeMs(endText);

  const commit = async () => {
    const s = parseTimeMs(startText);
    const e = parseTimeMs(endText);
    if (s === null || e === null) {
      setErr("시간 형식이 올바르지 않습니다 (예: 00:05 또는 01:12.5).");
      return;
    }
    if (e <= s) {
      setErr("종료 시간은 시작 시간보다 뒤여야 합니다.");
      return;
    }
    await setMediaOptions({
      trimStartMs: s > 0 ? s : undefined,
      trimEndMs: durationMs && e >= durationMs ? undefined : e,
    });
    onClose();
  };

  const reset = async () => {
    await setMediaOptions({ trimStartMs: undefined, trimEndMs: undefined });
    onClose();
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal" role="dialog" aria-label={title}>
        <div className="ins-modal-title">
          <span>{title}</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body media-trim-body">
          {previewSrc && (
            <video ref={previewRef} className="media-trim-preview" src={previewSrc} muted preload="auto" onLoadedMetadata={() => seek(media.trimStartMs ?? 0)} />
          )}
          <label className="media-trim-row">
            <span>시작 시간</span>
            <input
              className="ins-text"
              value={startText}
              onChange={(e) => {
                setErr("");
                setStartText(e.target.value);
                seek(parseTimeMs(e.target.value));
              }}
            />
          </label>
          <input
            type="range"
            min={0}
            max={maxMs}
            step={100}
            value={Math.min(maxMs, parsedStart ?? 0)}
            onChange={(e) => {
              setErr("");
              setStartText(formatTimeMs(Number(e.target.value)));
              seek(Number(e.target.value));
            }}
          />
          <label className="media-trim-row">
            <span>종료 시간</span>
            <input
              className="ins-text"
              value={endText}
              onChange={(e) => {
                setErr("");
                setEndText(e.target.value);
                seek(parseTimeMs(e.target.value));
              }}
            />
          </label>
          <input
            type="range"
            min={100}
            max={maxMs}
            step={100}
            value={Math.min(maxMs, parsedEnd ?? maxMs)}
            onChange={(e) => {
              setErr("");
              setEndText(formatTimeMs(Number(e.target.value)));
              seek(Number(e.target.value));
            }}
          />
          {err && <div className="media-trim-err">{err}</div>}
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn" onClick={() => void reset()}>
            트리밍 초기화
          </button>
          <button type="button" className="ins-btn is-primary" onClick={() => void commit()}>
            적용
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

/** 상황별 탭 "미디어 재생": 비디오 또는 오디오 개체 하나를 고르면 보인다 */
function MediaTab() {
  const vid = useSelectedObject("video");
  const aud = useSelectedObject("audio");
  const el = vid ?? aud;
  const currentSlideId = useEditor((s) => currentSlide(s)?.id);

  const [playing, setPlaying] = useState(false);
  const [curMs, setCurMs] = useState(0);
  const [durMs, setDurMs] = useState(0);
  const [trimOpen, setTrimOpen] = useState(false);

  const elId = el?.id ?? "";
  const trimEndMs = el?.content.media.trimEndMs;
  const trimEndRef = useRef(trimEndMs);
  trimEndRef.current = trimEndMs;
  useEffect(() => {
    setPlaying(false);
    setCurMs(0);
    setDurMs(0);
    if (!elId) return;
    // 옵션을 바꾸면 캔버스가 다시 그려져 미디어 요소가 새로 생긴다. 문서에서 이벤트를 받아 새 요소도 따라가고,
    // 새 요소는 보던 위치와 재생 상태를 이어받는다.
    let last: { node: HTMLMediaElement; time: number; playing: boolean } | null = null;
    const sync = () => {
      const node = findMediaNode(elId);
      if (!node) return;
      if (last && last.node !== node) {
        if (node.readyState < HTMLMediaElement.HAVE_METADATA) return;
        node.currentTime = last.time;
        if (last.playing) void node.play().catch(() => {});
      }
      const end = trimEndRef.current;
      if (end !== undefined && !node.paused && node.currentTime * 1000 >= end) node.pause();
      last = { node, time: node.currentTime || 0, playing: last && last.node !== node ? last.playing : !node.paused && !node.ended };
      setPlaying(!node.paused && !node.ended);
      setCurMs(Math.round((node.currentTime || 0) * 1000));
      setDurMs(Number.isFinite(node.duration) ? Math.round(node.duration * 1000) : 0);
    };
    sync();
    // 미디어 이벤트는 버블링하지 않으므로 캡처로 받는다
    const events = ["play", "pause", "ended", "timeupdate", "loadedmetadata"];
    for (const e of events) document.addEventListener(e, sync, true);
    return () => {
      for (const e of events) document.removeEventListener(e, sync, true);
    };
  }, [elId, currentSlideId]);

  if (!el) return null;
  const media = el.content.media;
  const isVideo = el.content.type === "video";
  const startMode: MediaStart = media.start ?? (media.autoplay ? "auto" : "on-click");
  const effectiveVol = media.volume ?? 1;
  const bookmarks: MediaBookmark[] = media.bookmarks ?? [];
  const label = customElementName(el) || (isVideo ? "비디오" : "오디오");

  const togglePlay = () => {
    const node = findMediaNode(el.id);
    if (!node) return;
    if (node.paused || node.ended) {
      node.volume = effectiveVol;
      node.muted = !!media.muted;
      const at = node.currentTime * 1000;
      const start = media.trimStartMs ?? 0;
      if (at < start || (media.trimEndMs !== undefined && at >= media.trimEndMs)) node.currentTime = start / 1000;
      void node.play().catch(() => {});
    } else {
      node.pause();
    }
  };

  const addBookmarkHere = async () => {
    const node = findMediaNode(el.id);
    const ms = node ? Math.round((node.currentTime || 0) * 1000) : curMs;
    await setMediaOptions(addMediaBookmark(media, ms));
  };

  const jumpToBookmark = (bm: MediaBookmark) => {
    const node = findMediaNode(el.id);
    if (!node) return;
    node.currentTime = bm.timeMs / 1000;
    setCurMs(bm.timeMs);
  };

  const removeBookmark = async (bmId: string) => {
    await setMediaOptions(removeMediaBookmark(media, bmId));
  };

  return (
    <>
      <RibbonGroup label="미리 보기">
        <RibbonButton
          size="large"
          icon={playing ? Pause : Play}
          label={playing ? "일시정지" : "재생"}
          active={playing}
          title={`${label} 미리 보기 (${formatTimeMs(curMs)})`}
          onClick={togglePlay}
        />
      </RibbonGroup>

      <RibbonGroup label="책갈피">
        <RibbonButton
          size="large"
          icon={BookmarkPlus}
          label="책갈피 추가"
          title="현재 재생 위치에 책갈피를 추가합니다"
          onClick={() => void addBookmarkHere()}
        />
        <RibbonDropdown icon={Bookmark} label={`책갈피 (${bookmarks.length})`} title="추가한 책갈피로 이동하거나 삭제합니다">
          {(close) => (
            <>
              <MenuHeader>타임라인 책갈피</MenuHeader>
              {bookmarks.length === 0 ? (
                <div className="media-bm-empty">책갈피가 없습니다</div>
              ) : (
                bookmarks.map((bm) => (
                  <div key={bm.id} className="media-bm-item">
                    <button
                      type="button"
                      className="menu-item"
                      onClick={() => {
                        jumpToBookmark(bm);
                        close();
                      }}
                    >
                      <span className="menu-label">{bm.label || bm.id}</span>
                      <span className="menu-hint">{formatTimeMs(bm.timeMs)}</span>
                    </button>
                    <button
                      type="button"
                      className="media-bm-del"
                      title="책갈피 삭제"
                      onClick={(e) => {
                        e.stopPropagation();
                        void removeBookmark(bm.id);
                      }}
                    >
                      <Trash2 size={13} />
                    </button>
                  </div>
                ))
              )}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="편집">
        <RibbonButton
          size="large"
          icon={Scissors}
          label={isVideo ? "비디오 자르기" : "오디오 자르기"}
          active={media.trimStartMs !== undefined || media.trimEndMs !== undefined}
          title="재생 시작/종료 지점을 트리밍합니다"
          onClick={() => setTrimOpen(true)}
        />
        <RibbonStack>
          <RibbonNumber
            label="페이드 인"
            value={(media.fadeInMs ?? 0) / 1000}
            min={0}
            max={60}
            step={0.1}
            suffix="초"
            width={58}
            onCommit={(v) => void setMediaOptions({ fadeInMs: v > 0 ? Math.round(v * 1000) : undefined })}
          />
          <RibbonNumber
            label="페이드 아웃"
            value={(media.fadeOutMs ?? 0) / 1000}
            min={0}
            max={60}
            step={0.1}
            suffix="초"
            width={58}
            onCommit={(v) => void setMediaOptions({ fadeOutMs: v > 0 ? Math.round(v * 1000) : undefined })}
          />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="재생 옵션">
        <RibbonStack>
          <RibbonDropdown
            icon={media.muted ? VolumeX : Volume2}
            label={`볼륨: ${media.muted ? "음소거" : `${Math.round(effectiveVol * 100)}%`}`}
            title="미디어 재생 볼륨 설정"
          >
            {(close) => (
              <>
                <MenuHeader>볼륨 수준</MenuHeader>
                {VOLUME_PRESETS.map((p) => (
                  <MenuItem
                    key={p.value}
                    label={p.label}
                    checked={!media.muted && Math.abs(effectiveVol - p.value) < 0.01}
                    onClick={() => {
                      close();
                      void setMediaOptions({ volume: p.value, muted: false });
                    }}
                  />
                ))}
                <MenuSeparator />
                <MenuItem
                  label={media.muted ? "음소거 해제" : "음소거"}
                  checked={!!media.muted}
                  onClick={() => {
                    close();
                    void setMediaOptions({ muted: !media.muted });
                  }}
                />
              </>
            )}
          </RibbonDropdown>
          <RibbonDropdown icon={PlayCircle} label={`시작: ${START_LABELS[startMode]}`} title="쇼에서 미디어가 시작되는 시점">
            {(close) => (
              <>
                <MenuHeader>재생 시작</MenuHeader>
                {(Object.keys(START_LABELS) as MediaStart[]).map((k) => (
                  <MenuItem
                    key={k}
                    label={START_LABELS[k]}
                    checked={startMode === k}
                    onClick={() => {
                      close();
                      void setMediaOptions({ start: k });
                    }}
                  />
                ))}
              </>
            )}
          </RibbonDropdown>
        </RibbonStack>

        <RibbonStack>
          <RibbonButton
            icon={Layers}
            label="슬라이드 간 재생"
            active={!!media.playAcrossSlides}
            title="다음 슬라이드로 넘어가도 재생을 멈추지 않고 계속합니다"
            onClick={() => void setMediaOptions({ playAcrossSlides: !media.playAcrossSlides })}
          />
          <RibbonButton
            icon={Repeat}
            label="반복 재생"
            active={!!media.loop}
            title="끝나면 처음부터 다시 재생합니다"
            onClick={() => void setMediaOptions({ loop: !media.loop })}
          />
          <RibbonButton
            icon={EyeOff}
            label="재생하지 않을 때 숨기기"
            active={!!media.hideWhileNotPlaying}
            title="재생 중이 아닐 때는 미디어 아이콘/프레임을 숨깁니다"
            onClick={() => void setMediaOptions({ hideWhileNotPlaying: !media.hideWhileNotPlaying })}
          />
        </RibbonStack>

        <RibbonStack>
          <RibbonButton
            icon={RotateCcw}
            label="재생 후 되감기"
            active={!!media.rewindAfterPlay}
            title="재생이 끝나면 시작 지점으로 되돌립니다"
            onClick={() => void setMediaOptions({ rewindAfterPlay: !media.rewindAfterPlay })}
          />
        </RibbonStack>
      </RibbonGroup>

      {trimOpen && (
        <TrimDialog
          title={isVideo ? "비디오 자르기" : "오디오 자르기"}
          media={media}
          durationMs={durMs}
          previewSrc={isVideo ? findMediaNode(el.id)?.currentSrc : undefined}
          onClose={() => setTrimOpen(false)}
        />
      )}
    </>
  );
}

const tab: RibbonTabDef = {
  id: "media",
  label: "미디어 재생",
  order: 102,
  Component: MediaTab,
  visible: () => (selectedObject("video") ?? selectedObject("audio")) !== null,
};
export default tab;

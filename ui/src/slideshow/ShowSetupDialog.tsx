import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { editor } from "../editor/store.ts";
import type { ShowKind, ShowSettings, StageFit } from "../model.ts";
import { normalizeShowSettings } from "./showConfig.ts";

const PEN_COLORS = [
  { value: "#e11d48", label: "빨강" },
  { value: "#111827", label: "검정" },
  { value: "#ffffff", label: "흰색" },
  { value: "#2563eb", label: "파랑" },
  { value: "#16a34a", label: "초록" },
  { value: "#f59e0b", label: "주황" },
];

const LASER_COLORS = [
  { value: "#ff2020", label: "빨강" },
  { value: "#22c55e", label: "초록" },
  { value: "#3b82f6", label: "파랑" },
];

type SlideRangeMode = "all" | "range" | "custom";

/** 쇼 설정 대화상자: 쇼 형식·슬라이드 범위/사용자 지정 쇼·쇼 옵션·화면 비율·도구 색 일괄 설정 */
export function ShowSetupDialog({ onClose }: { onClose: () => void }) {
  const doc = editor().doc;
  const totalSlides = Math.max(1, doc?.slides.length ?? 1);
  const initShow = doc?.show ?? { loopUntilEsc: false };
  const customShows = initShow.customShows ?? [];

  const [kind, setKind] = useState<ShowKind>(initShow.kind ?? "speaker");
  const [rangeMode, setRangeMode] = useState<SlideRangeMode>(() =>
    initShow.activeCustomShow && customShows.some((c) => c.id === initShow.activeCustomShow)
      ? "custom"
      : initShow.slideFrom !== undefined || initShow.slideTo !== undefined
        ? "range"
        : "all",
  );
  const [slideFrom, setSlideFrom] = useState(initShow.slideFrom ?? 1);
  const [slideTo, setSlideTo] = useState(initShow.slideTo ?? totalSlides);
  const [activeCustomShow, setActiveCustomShow] = useState(initShow.activeCustomShow ?? customShows[0]?.id ?? "");

  const [loopUntilEsc, setLoopUntilEsc] = useState(initShow.loopUntilEsc);
  const [withoutNarration, setWithoutNarration] = useState(!!initShow.withoutNarration);
  const [withoutAnimation, setWithoutAnimation] = useState(!!initShow.withoutAnimation);
  const [useTimings, setUseTimings] = useState(initShow.useTimings !== false);
  const [showMediaControls, setShowMediaControls] = useState(initShow.showMediaControls !== false);
  const [tools, setTools] = useState(initShow.tools !== false);
  const [fit, setFit] = useState<StageFit>(initShow.fit ?? "letterbox");
  const [penColor, setPenColor] = useState(initShow.penColor ?? PEN_COLORS[0].value);
  const [laserColor, setLaserColor] = useState(initShow.laserColor ?? LASER_COLORS[0].value);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const apply = async () => {
    if (!doc) return;
    const patch: Partial<ShowSettings> = {
      kind,
      loopUntilEsc: kind === "kiosk" ? true : loopUntilEsc,
      withoutNarration,
      withoutAnimation,
      useTimings,
      showMediaControls,
      tools,
      fit,
      penColor,
      laserColor,
      slideFrom: rangeMode === "range" ? slideFrom : undefined,
      slideTo: rangeMode === "range" ? slideTo : undefined,
      activeCustomShow: rangeMode === "custom" && activeCustomShow ? activeCustomShow : undefined,
    };
    const nextShow = normalizeShowSettings(doc.show, patch, doc.slides.length);
    const ok = await editor().apply({ type: "setShowSettings", show: nextShow });
    if (ok) onClose();
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal ss-setup-modal" role="dialog" aria-label="쇼 설정">
        <div className="ins-modal-title">
          <span>쇼 설정</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="ins-modal-body ss-setup-body">
          <div className="ss-setup-cols">
            <div className="ss-setup-section">
              <div className="ins-field-head">쇼 형식</div>
              <label className="ins-radio">
                <input type="radio" name="show-kind" checked={kind === "speaker"} onChange={() => setKind("speaker")} />
                발표자가 진행 (전체 화면)
              </label>
              <label className="ins-radio">
                <input type="radio" name="show-kind" checked={kind === "window"} onChange={() => setKind("window")} />
                웹 형식으로 진행 (창)
              </label>
              <label className="ins-radio">
                <input type="radio" name="show-kind" checked={kind === "kiosk"} onChange={() => setKind("kiosk")} />
                대화형 자동 진행 (키오스크)
              </label>

              <div className="ins-field-head">쇼 옵션</div>
              <label className="ins-check">
                <input
                  type="checkbox"
                  checked={kind === "kiosk" ? true : loopUntilEsc}
                  disabled={kind === "kiosk"}
                  onChange={(e) => setLoopUntilEsc(e.target.checked)}
                />
                Esc 키를 누를 때까지 계속 실행
              </label>
              <label className="ins-check">
                <input type="checkbox" checked={withoutNarration} onChange={(e) => setWithoutNarration(e.target.checked)} />
                설명(내레이션) 없이 보기
              </label>
              <label className="ins-check">
                <input type="checkbox" checked={withoutAnimation} onChange={(e) => setWithoutAnimation(e.target.checked)} />
                애니메이션 없이 보기
              </label>
              <label className="ins-check">
                <input type="checkbox" checked={useTimings} onChange={(e) => setUseTimings(e.target.checked)} />
                시간 사용 (자동 넘김)
              </label>
              <label className="ins-check">
                <input type="checkbox" checked={showMediaControls} onChange={(e) => setShowMediaControls(e.target.checked)} />
                미디어 컨트롤 표시
              </label>
              <label className="ins-check">
                <input type="checkbox" checked={tools} onChange={(e) => setTools(e.target.checked)} />
                발표 도구 표시 (펜·레이저)
              </label>
            </div>

            <div className="ss-setup-section">
              <div className="ins-field-head">슬라이드 표시</div>
              <label className="ins-radio">
                <input type="radio" name="slide-range" checked={rangeMode === "all"} onChange={() => setRangeMode("all")} />
                모두 (1~{totalSlides})
              </label>
              <label className="ins-radio">
                <input type="radio" name="slide-range" checked={rangeMode === "range"} onChange={() => setRangeMode("range")} />
                시작 ~ 끝
              </label>
              <div className={`ss-range-inputs${rangeMode === "range" ? "" : " is-disabled"}`}>
                <input
                  type="number"
                  className="ins-text"
                  min={1}
                  max={totalSlides}
                  disabled={rangeMode !== "range"}
                  value={slideFrom}
                  onChange={(e) => setSlideFrom(Math.max(1, Math.min(totalSlides, Number(e.target.value) || 1)))}
                />
                <span>~</span>
                <input
                  type="number"
                  className="ins-text"
                  min={1}
                  max={totalSlides}
                  disabled={rangeMode !== "range"}
                  value={slideTo}
                  onChange={(e) => setSlideTo(Math.max(1, Math.min(totalSlides, Number(e.target.value) || totalSlides)))}
                />
              </div>
              <label className="ins-radio">
                <input
                  type="radio"
                  name="slide-range"
                  disabled={customShows.length === 0}
                  checked={rangeMode === "custom"}
                  onChange={() => setRangeMode("custom")}
                />
                사용자 지정 쇼
              </label>
              <select
                className="rb-select"
                disabled={rangeMode !== "custom" || customShows.length === 0}
                value={activeCustomShow}
                onChange={(e) => setActiveCustomShow(e.target.value)}
              >
                {customShows.length === 0 ? (
                  <option value="">등록된 쇼 없음</option>
                ) : (
                  customShows.map((cs) => (
                    <option key={cs.id} value={cs.id}>
                      {cs.name} ({cs.slideIds.length}장)
                    </option>
                  ))
                )}
              </select>

              <div className="ins-field-head">화면 및 도구</div>
              <label className="ss-setup-row">
                <span>화면 맞춤</span>
                <select className="rb-select" value={fit} onChange={(e) => setFit(e.target.value as StageFit)}>
                  <option value="letterbox">비율 유지 (검은 여백)</option>
                  <option value="fill">화면 채우기</option>
                </select>
              </label>
              <label className="ss-setup-row">
                <span>펜 색</span>
                <select className="rb-select" value={penColor} onChange={(e) => setPenColor(e.target.value)}>
                  {PEN_COLORS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
              <label className="ss-setup-row">
                <span>레이저 색</span>
                <select className="rb-select" value={laserColor} onChange={(e) => setLaserColor(e.target.value)}>
                  {LASER_COLORS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>
        </div>

        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" onClick={() => void apply()}>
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

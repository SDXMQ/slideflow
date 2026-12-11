import { BookOpen, LayoutGrid, Maximize, Minus, MonitorPlay, NotebookPen, Plus, RectangleHorizontal } from "lucide-react";
import { useEditor, type ViewMode } from "../editor/store.ts";

const ZOOM_MIN = 0.1;
const ZOOM_MAX = 4;
const ZOOM_STEP = 0.1;

/** 하단 상태 표시줄: 슬라이드 n/m, 노트 토글, 보기 전환, 확대/축소, 창에 맞춤 */
export function StatusBar() {
  const doc = useEditor((s) => s.doc);
  const current = useEditor((s) => s.currentSlideId);
  const view = useEditor((s) => s.view);
  const setView = useEditor((s) => s.setView);
  const zoom = useEditor((s) => s.zoom);
  const scale = useEditor((s) => s.effectiveScale);
  const setZoom = useEditor((s) => s.setZoom);
  const showNotes = useEditor((s) => s.showNotes);
  const toggle = useEditor((s) => s.toggle);
  const startShow = useEditor((s) => s.startShow);

  const n = (doc?.slides.findIndex((s) => s.id === current) ?? -1) + 1;
  const m = doc?.slides.length ?? 0;
  const pct = Math.round(scale * 100);
  const setPct = (v: number) => setZoom(Math.min(ZOOM_MAX, Math.max(ZOOM_MIN, Math.round(v * 100) / 100)));

  const viewBtn = (mode: ViewMode, Icon: typeof RectangleHorizontal, title: string) => (
    <button type="button" className={`sb-btn${view === mode ? " is-active" : ""}`} title={title} onClick={() => setView(mode)}>
      <Icon size={15} />
    </button>
  );

  return (
    <footer className="statusbar">
      <span className="sb-text">{view === "master" ? "슬라이드 마스터" : `슬라이드 ${n}/${m}`}</span>
      <span className="sb-spacer" />
      <button type="button" className={`sb-btn sb-label${showNotes ? " is-active" : ""}`} onClick={() => toggle("showNotes")} title="슬라이드 노트">
        <NotebookPen size={14} /> 노트
      </button>
      {viewBtn("normal", RectangleHorizontal, "기본")}
      {viewBtn("sorter", LayoutGrid, "여러 슬라이드")}
      {viewBtn("reading", BookOpen, "읽기용 보기")}
      <button type="button" className="sb-btn" title="현재 슬라이드부터 쇼 (Shift+F5)" onClick={() => startShow("current")}>
        <MonitorPlay size={15} />
      </button>
      <span className="sb-divider" />
      <button type="button" className="sb-btn" title="축소" onClick={() => setPct(scale - ZOOM_STEP)}>
        <Minus size={14} />
      </button>
      <input
        className="zoom-slider"
        type="range"
        min={ZOOM_MIN * 100}
        max={ZOOM_MAX * 100}
        value={pct}
        onChange={(e) => setPct(Number(e.target.value) / 100)}
        title="확대/축소"
      />
      <button type="button" className="sb-btn" title="확대" onClick={() => setPct(scale + ZOOM_STEP)}>
        <Plus size={14} />
      </button>
      <span className="sb-text zoom-pct">{pct}%</span>
      <button type="button" className={`sb-btn${zoom === "fit" ? " is-active" : ""}`} title="현재 창 크기에 맞춤" onClick={() => setZoom("fit")}>
        <Maximize size={14} />
      </button>
    </footer>
  );
}

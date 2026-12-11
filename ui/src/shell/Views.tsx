import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { X } from "lucide-react";
import { moveSlide } from "../editor/actions.ts";
import { isHiddenByCollapse, sectionRanges, useSections } from "../editor/sections.ts";
import { editor, useEditor } from "../editor/store.ts";
import { panes } from "../panes/registry.ts";
import { fitStage } from "../stage/fit.ts";
import { ContextMenu, type ContextMenuState } from "./ContextMenu.tsx";
import { SectionHeader } from "./SectionHeader.tsx";
import { SlideThumb } from "./SlideThumb.tsx";

/** 여러 슬라이드 보기: 격자 썸네일, 드래그로 순서 변경, 더블클릭하면 기본 보기로 */
export function SorterView() {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const current = useEditor((s) => s.currentSlideId);
  const zoom = useEditor((s) => s.effectiveScale);
  const [dragId, setDragId] = useState<string | null>(null);
  const [menu, setMenu] = useState<ContextMenuState | null>(null);
  const collapsed = useSections((s) => s.collapsed);
  if (!doc) return null;
  const sections = sectionRanges(doc);
  const w = Math.round(Math.min(480, Math.max(120, 240 * Math.max(zoom, 0.3) * 2)));
  return (
    <div className="sorter">
      {doc.slides.map((s, i) => [
        sections
          .filter((r) => r.start === i)
          .map((r) => <SectionHeader key={`sec-${r.section.id}`} range={r} variant="sorter" onMenu={setMenu} />),
        isHiddenByCollapse(doc, i, collapsed) ? null : (
        <div
          key={s.id}
          className={`sorter-item${s.id === current ? " is-current" : ""}`}
          draggable
          onDragStart={() => setDragId(s.id)}
          onDragOver={(e) => dragId && e.preventDefault()}
          onDrop={() => {
            if (dragId && dragId !== s.id) moveSlide(dragId, i);
            setDragId(null);
          }}
          onClick={() => editor().selectSlide(s.id)}
          onDoubleClick={() => {
            editor().selectSlide(s.id);
            editor().setView("normal");
          }}
        >
          <SlideThumb html={html[s.id] ?? ""} width={w} stageW={doc.meta.size.width} stageH={doc.meta.size.height} />
          <span className="sorter-num">{i + 1}</span>
        </div>
        ),
      ])}
      {menu && <ContextMenu {...menu} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** 읽기용 보기: 편집 없이 현재 슬라이드를 창에 맞춰 보여 준다. ←/→ 로 이동 */
export function ReadingView() {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const current = useEditor((s) => s.currentSlideId);
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setBox({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  if (!doc) return null;
  const { width, height } = doc.meta.size;
  const fit = fitStage(box.w, box.h, width, height, 24);
  const go = (d: number) => {
    const i = doc.slides.findIndex((s) => s.id === current);
    const n = doc.slides[i + d];
    if (n) editor().selectSlide(n.id);
  };
  return (
    <div
      ref={ref}
      className="reading-view"
      tabIndex={0}
      onKeyDown={(e) => {
        if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") go(1);
        if (e.key === "ArrowLeft" || e.key === "PageUp") go(-1);
        if (e.key === "Escape") editor().setView("normal");
      }}
      onClick={() => go(1)}
    >
      {current && <SlideThumb html={html[current] ?? ""} width={width * fit.scale} stageW={width} stageH={height} />}
    </div>
  );
}

/** 오른쪽 작업 창 호스트 (panes/ 에 등록된 창) */
export function RightPaneHost() {
  const id = useEditor((s) => s.rightPane);
  const mode = useEditor((s) => s.mode);
  const pane = id ? panes[id] : undefined;
  // 프레젠테이션 모드로 바꾸면 프론트엔드 전용 작업 창은 닫는다. (모드를 바꾼 순간에만: 프레젠테이션 모드에서
  // 개체를 눌러 여는 경우는 그대로 둔다)
  useEffect(() => {
    const cur = editor().rightPane;
    if (mode === "presentation" && cur && panes[cur]?.level === "frontend") editor().toggleRightPane(cur);
  }, [mode]);
  if (!pane) return null;
  return (
    <aside className="right-pane" style={{ width: pane.width ?? 300 }}>
      <div className="right-pane-head">
        <span>{pane.title}</span>
        <button type="button" className="icon-btn" title="닫기" onClick={() => editor().toggleRightPane(pane.id)}>
          <X size={14} />
        </button>
      </div>
      <div className="right-pane-body">
        <pane.Component />
      </div>
    </aside>
  );
}

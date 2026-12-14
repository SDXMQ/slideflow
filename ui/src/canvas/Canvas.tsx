import { scopeStylesheet } from "../editor/web.ts";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { Lock } from "lucide-react";
import { activateTabForElement, expandToGroups } from "../editor/actions.ts";
import { ContextMenu } from "../shell/ContextMenu.tsx";
import { objectMenu, slideMenu, useCanvasMenu } from "./contextMenus.tsx";
import { CanvasDialogs } from "./CanvasDialogs.tsx";
import { useCrop } from "../editor/picture.ts";
import { usePointEdit } from "../editor/pointEdit.ts";
import { insertDroppedFiles } from "../editor/insert.ts";
import { editor, useEditor } from "../editor/store.ts";
import { findSlide, type Frame, type Id } from "../model.ts";
import { STAGE_HEIGHT, STAGE_WIDTH } from "../stage/constants.ts";
import { fitStage } from "../stage/fit.ts";
import { boundsOf, HANDLES, resizeFrame, rotationFromPointer, roundFrame, snapBox, type Handle } from "./geometry.ts";
import { canvasLayers } from "./registry.ts";
import { recordMoves, useAnimRec } from "../animation/record.ts";
import { editTextAt, TextEditor } from "./TextEditor.tsx";
import { startTableEditAt } from "./layers/table.tsx";
import { openObjectPane } from "../editor/objects.ts";
import { SlideFlow } from "../slideshow/runtime.ts";
import { descendants, layoutTree, paintOrder, reorderCommand } from "../editor/autolayout.ts";
import { frameAt, framesCommand, previewClasses, useActiveBreakpoint } from "../editor/breakpoint.ts";

const PAD = 40;
const SNAP_PX = 6;

/** 캔버스 클릭·드래그 시 브라우저 네이티브 선택(파란 하이라이트)이 남지 않도록 정리한다 */
function clearBrowserSelection() {
  const sel = window.getSelection?.();
  if (sel && sel.rangeCount > 0) sel.removeAllRanges();
}

type Drag =
  | { kind: "move"; ids: Id[]; carry: Id[]; start: Record<Id, Frame>; px: number; py: number; moved: boolean }
  | { kind: "resize"; id: Id; start: Frame; handle: Handle; px: number; py: number; lock: boolean }
  | { kind: "groupResize"; start: Record<Id, Frame>; box: Frame; handle: Handle; px: number; py: number; lock: boolean }
  | { kind: "rotate"; id: Id; start: Frame }
  | { kind: "marquee"; x0: number; y0: number; x1: number; y1: number; additive: boolean; base: Id[] };

/**
 * 가운데 편집 캔버스. 코어가 렌더한 슬라이드 HTML 위에 선택 오버레이를 그린다.
 * 드래그 중에는 DOM만 바꾸고(IPC 없음), pointerup 에서 setFrames 1회 커밋 (DESIGN §3).
 */
export function Canvas() {
  const slideId = useEditor((s) => s.currentSlideId);
  const slideHtml = useEditor((s) => (s.currentSlideId ? s.slideHtml[s.currentSlideId] : "")) ?? "";
  const runtimeCss = useEditor((s) => s.runtimeCss);
  const docStylesheet = useEditor((s) => s.doc?.stylesheet ?? "");
  const doc = useEditor((s) => s.doc);
  const selection = useEditor((s) => s.selection);
  const editingTextId = useEditor((s) => s.editingTextId);
  const zoom = useEditor((s) => s.zoom);
  const tool = useEditor((s) => s.tool);
  const showGrid = useEditor((s) => s.showGrid);
  const showGuides = useEditor((s) => s.showGuides);
  const showRuler = useEditor((s) => s.showRuler);

  const slide = findSlide(doc, slideId);
  // 반응형 미리보기 (프론트엔드 모드): 중단점 화면 크기로 그리고, 위치·크기는 그 중단점 재정의
  const bp = useActiveBreakpoint();
  const stageW = bp?.width ?? doc?.meta.size.width ?? STAGE_WIDTH;
  const stageH = bp?.height ?? doc?.meta.size.height ?? STAGE_HEIGHT;
  const [flowFrames, setFlowFrames] = useState<Record<Id, Frame>>({});

  const viewportRef = useRef<HTMLDivElement>(null);
  const contentRef = useRef<HTMLDivElement>(null);
  const [vp, setVp] = useState({ w: 0, h: 0 });
  const [preview, setPreviewState] = useState<Record<Id, Frame> | null>(null);
  const previewRef = useRef<Record<Id, Frame> | null>(null);
  const setPreview = (p: Record<Id, Frame> | null) => {
    previewRef.current = p;
    setPreviewState(p);
  };
  const [guides, setGuides] = useState<{ v: number[]; h: number[] }>({ v: [], h: [] });
  const [marquee, setMarquee] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const [dropActive, setDropActive] = useState(false);
  const dropDepthRef = useRef(0);
  const dragRef = useRef<Drag | null>(null);
  /** 마지막으로 누른 개체 (두 번 클릭은 포인터 캡처 때문에 뷰포트로 오므로 이것으로 대상을 안다) */
  const lastDownRef = useRef<Id | null>(null);
  const menu = useCanvasMenu((m) => m.menu);
  const openMenu = useCanvasMenu((m) => m.open);
  const closeMenu = useCanvasMenu((m) => m.close);
  const cropId = useCrop((c) => c.elementId);
  const pointEditId = usePointEdit((p) => p.elementId);
  const rafRef = useRef(0);

  useLayoutEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const update = () => setVp({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const fit = fitStage(vp.w, vp.h, stageW, stageH, PAD);
  const scale = zoom === "fit" ? fit.scale : zoom;
  const innerW = Math.max(vp.w, stageW * scale + PAD * 2);
  const innerH = Math.max(vp.h, stageH * scale + PAD * 2);
  const offX = (innerW - stageW * scale) / 2;
  const offY = (innerH - stageH * scale) / 2;

  useEffect(() => {
    if (scale > 0) editor().setEffectiveScale(scale);
  }, [scale]);

  const toStage = useCallback(
    (cx: number, cy: number) => {
      const r = contentRef.current?.getBoundingClientRect();
      if (!r) return { x: 0, y: 0 };
      return { x: (cx - r.left) / scale, y: (cy - r.top) / scale };
    },
    [scale],
  );

  const renderRoot = useCallback(() => contentRef.current, []);

  const frames = useMemo(() => {
    const m: Record<Id, Frame> = {};
    slide?.elements.forEach((e) => (m[e.id] = preview?.[e.id] ?? flowFrames[e.id] ?? frameAt(doc, e, bp)));
    return m;
  }, [slide, preview, doc, bp, flowFrames]);

  // 중단점 미리보기: 오토 레이아웃 자식은 브라우저가 놓은 자리를 잰다 (코어 계산은 데스크톱 기준)
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root || !bp) return setFlowFrames({});
    const base = root.getBoundingClientRect();
    const k = base.width ? stageW / base.width : 1;
    const m: Record<Id, Frame> = {};
    for (const node of root.querySelectorAll<HTMLElement>(".sf-el.sf-flow[data-el-id]")) {
      const r = node.getBoundingClientRect();
      m[node.dataset.elId!] = { x: (r.left - base.left) * k, y: (r.top - base.top) * k, w: r.width * k, h: r.height * k, rotation: 0 };
    }
    setFlowFrames(m);
  }, [slideHtml, bp, stageW, scale]);

  // 드래그 미리보기: 렌더된 요소 DOM 에 직접 frame 반영
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root || !preview) return;
    for (const [id, f] of Object.entries(preview)) {
      const el = root.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(id)}"]`);
      // 오토 레이아웃 자식은 부모의 flex·grid 가 놓으므로 DOM 을 옮기지 않는다
      if (!el || el.classList.contains("sf-flow")) continue;
      // 중단점 재정의 규칙은 !important 라서 미리보기도 important 로 덮는다
      const imp = bp ? "important" : "";
      el.style.setProperty("left", `${f.x}px`, imp);
      el.style.setProperty("top", `${f.y}px`, imp);
      el.style.setProperty("width", `${f.w}px`, imp);
      el.style.setProperty("height", `${f.h}px`, imp);
      el.style.setProperty("transform", f.rotation ? `rotate(${f.rotation}deg)` : "", imp);
    }
  }, [preview, bp]);

  // 텍스트 자동 맞춤: 넘치면 글자 줄이기(shrink), 상자 높이를 글에 맞추기(resize → 직전 Undo 단계에 덧붙여 frame 수정)
  const amendedRef = useRef("");
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root) return;
    const run = () => {
      if (contentRef.current !== root) return;
      SlideFlow.fitText(root);
      const s = editor();
      const els = findSlide(s.doc, s.currentSlideId)?.elements ?? [];
      const frames: [Id, Frame][] = [];
      for (const node of root.querySelectorAll<HTMLElement>('.sf-el[data-autofit="resize"]')) {
        const id = node.dataset.elId;
        const body = node.querySelector<HTMLElement>(":scope > .sf-text-body");
        const el = els.find((e) => e.id === id);
        if (!id || !body || !el || id === s.editingTextId) continue;
        const h = Math.ceil(body.offsetHeight + node.offsetHeight - node.clientHeight);
        if (h > 0 && Math.abs(h - el.frame.h) > 1) frames.push([id, { ...el.frame, h }]);
      }
      const key = JSON.stringify(frames);
      // 중단점 미리보기 중에는 데스크톱 상자 높이를 고치지 않는다
      if (!frames.length || key === amendedRef.current || bp) return;
      amendedRef.current = key;
      void s.amend({ type: "setFrames", frames });
    };
    run();
    void document.fonts?.ready.then(run);
  }, [slideHtml, editingTextId, bp]);

  // 편집 중인 텍스트 요소는 렌더본을 숨긴다
  useLayoutEffect(() => {
    const root = contentRef.current;
    if (!root || !editingTextId) return;
    const el = root.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(editingTextId)}"]`);
    if (el) el.style.visibility = "hidden";
    return () => {
      if (el) el.style.visibility = "";
    };
  }, [editingTextId, slideHtml]);

  const snapLines = useCallback(
    (exclude: Set<Id>) => {
      const xs = [0, stageW / 2, stageW];
      const ys = [0, stageH / 2, stageH];
      slide?.elements.forEach((e) => {
        if (exclude.has(e.id) || e.hidden) return;
        const b = boundsOf([e.frame]);
        xs.push(b.x, b.x + b.w / 2, b.x + b.w);
        ys.push(b.y, b.y + b.h / 2, b.y + b.h);
      });
      return { xs, ys };
    },
    [slide, stageW, stageH],
  );

  const schedule = (fn: () => void) => {
    cancelAnimationFrame(rafRef.current);
    rafRef.current = requestAnimationFrame(fn);
  };

  const onPointerMove = (e: React.PointerEvent) => {
    const d = dragRef.current;
    if (!d) return;
    const p = toStage(e.clientX, e.clientY);
    const shift = e.shiftKey;
    const alt = e.altKey;
    schedule(() => {
      if (d.kind === "move") {
        let dx = p.x - d.px;
        let dy = p.y - d.py;
        if (!d.moved && Math.hypot(dx * scale, dy * scale) < 3) return;
        d.moved = true;
        if (shift) {
          // 수평/수직 고정
          if (Math.abs(dx) > Math.abs(dy)) dy = 0;
          else dx = 0;
        }
        const startFrames = d.ids.map((id) => d.start[id]);
        const b = boundsOf(startFrames);
        let g = { v: [] as number[], h: [] as number[] };
        if (!alt && showGuides) {
          const { xs, ys } = snapLines(new Set([...d.ids, ...d.carry]));
          const sn = snapBox({ ...b, x: b.x + dx, y: b.y + dy }, xs, ys, SNAP_PX / scale);
          dx += sn.dx;
          dy += sn.dy;
          g = sn.guides;
        }
        const next: Record<Id, Frame> = {};
        for (const id of [...d.ids, ...d.carry]) {
          const f = d.start[id] ?? frames[id];
          if (f) next[id] = { ...f, x: f.x + dx, y: f.y + dy };
        }
        setPreview(next);
        setGuides(g);
      } else if (d.kind === "resize") {
        // 비율 고정 개체는 늘 비율 유지 (Shift 는 고정 안 된 개체에서 비율 유지)
        const f = resizeFrame(d.start, d.handle, p.x - d.px, p.y - d.py, shift || d.lock, e.ctrlKey);
        setPreview({ [d.id]: f });
      } else if (d.kind === "groupResize") {
        // 묶음 상자를 늘린 비율대로 각 요소의 위치·크기를 함께 바꾼다
        const nb = resizeFrame(d.box, d.handle, p.x - d.px, p.y - d.py, shift || d.lock, e.ctrlKey);
        const sx = nb.w / Math.max(d.box.w, 1e-6);
        const sy = nb.h / Math.max(d.box.h, 1e-6);
        const next: Record<Id, Frame> = {};
        for (const [id, f] of Object.entries(d.start)) {
          next[id] = { ...f, x: nb.x + (f.x - d.box.x) * sx, y: nb.y + (f.y - d.box.y) * sy, w: Math.max(1, f.w * sx), h: Math.max(1, f.h * sy) };
        }
        setPreview(next);
      } else if (d.kind === "rotate") {
        setPreview({ [d.id]: { ...d.start, rotation: rotationFromPointer(d.start, p.x, p.y, shift) } });
      } else if (d.kind === "marquee") {
        d.x1 = p.x;
        d.y1 = p.y;
        const r = { x: Math.min(d.x0, d.x1), y: Math.min(d.y0, d.y1), w: Math.abs(d.x1 - d.x0), h: Math.abs(d.y1 - d.y0) };
        setMarquee(r);
        const hit = (slide?.elements ?? [])
          .filter((el) => {
            if (el.locked || el.hidden) return false;
            const b = boundsOf([el.frame]);
            return b.x >= r.x && b.y >= r.y && b.x + b.w <= r.x + r.w && b.y + b.h <= r.y + r.h;
          })
          .map((el) => el.id);
        const grouped = expandToGroups(slide, hit);
        editor().setSelection(d.additive ? [...new Set([...d.base, ...grouped])] : grouped);
      }
    });
  };

  const endDrag = async () => {
    const d = dragRef.current;
    dragRef.current = null;
    cancelAnimationFrame(rafRef.current);
    setGuides({ v: [], h: [] });
    setMarquee(null);
    if (!d || d.kind === "marquee") return;
    const pv = previewRef.current;
    if (!pv || (d.kind === "move" && !d.moved)) {
      setPreview(null);
      return;
    }
    const changed = Object.entries(pv).map(([id, f]) => [id, roundFrame(f)] as [Id, Frame]);
    if (useAnimRec.getState().recording) {
      // 움직임 녹화: 요소는 제자리에 두고 다음 클릭의 움직임으로 더한다
      if (contentRef.current) contentRef.current.innerHTML = slideHtml;
      setPreview(null);
      await recordMoves(changed);
      return;
    }
    // 오토 레이아웃 자식 하나를 끌었으면 위치 대신 프레임 안 순서를 바꾼다
    if (d.kind === "move" && d.ids.length === 1 && slide && layoutTree(slide).parent.has(d.ids[0])) {
      const cmd = reorderCommand(slide, d.ids[0], pv[d.ids[0]]);
      if (cmd) await editor().apply(cmd);
      setPreview(null);
      return;
    }
    const ok = await editor().apply(framesCommand(changed));
    // 실패하면 DOM 에 남은 미리보기를 지우고 원래 렌더로 롤백
    if (!ok && contentRef.current) contentRef.current.innerHTML = slideHtml;
    setPreview(null);
  };

  const startMove = (e: React.PointerEvent, id: Id) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    lastDownRef.current = id;
    const s = editor();
    let sel = s.selection;
    // 그룹 요소는 그룹째 (Alt: 그룹 안의 요소 하나만)
    const unit = e.altKey ? [id] : expandToGroups(slide, [id]);
    if (e.shiftKey || e.ctrlKey) {
      sel = sel.includes(id) ? sel.filter((x) => !unit.includes(x)) : [...new Set([...sel, ...unit])];
      s.setSelection(sel);
      if (!sel.includes(id)) {
        if (!s.editingTextId) clearBrowserSelection();
        return;
      }
    } else if (!sel.includes(id)) {
      sel = unit;
      s.setSelection(sel);
    }
    if (s.editingTextId) s.setEditingText(null);
    clearBrowserSelection();
    const p = toStage(e.clientX, e.clientY);
    const start: Record<Id, Frame> = {};
    // 잠긴 개체는 끌어도 움직이지 않는다
    const locked = new Set(slide?.elements.filter((el) => el.locked).map((el) => el.id));
    const movable = sel.filter((sid) => !locked.has(sid));
    if (!movable.length) return;
    // 오토 레이아웃: 선택한 프레임 안의 개체는 프레임을 따라 움직인다 (스냅·커밋 대상은 바깥 개체만)
    const tree = layoutTree(slide, true);
    const carry = new Set<Id>();
    movable.forEach((sid) => descendants(tree, sid).forEach((c) => carry.add(c)));
    movable.forEach((sid) => !carry.has(sid) && frames[sid] && (start[sid] = frames[sid]));
    carry.forEach((c) => frames[c] && (start[c] = frames[c]));
    const ids = Object.keys(start).filter((x) => !carry.has(x));
    dragRef.current = { kind: "move", ids, carry: [...carry], start, px: p.x, py: p.y, moved: false };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const startResize = (e: React.PointerEvent, id: Id, handle: Handle) => {
    e.stopPropagation();
    clearBrowserSelection();
    const p = toStage(e.clientX, e.clientY);
    const lock = !!slide?.elements.find((el) => el.id === id)?.lockAspect;
    dragRef.current = { kind: "resize", id, start: frames[id], handle, px: p.x, py: p.y, lock };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const startGroupResize = (e: React.PointerEvent, box: Frame, handle: Handle) => {
    e.stopPropagation();
    clearBrowserSelection();
    const p = toStage(e.clientX, e.clientY);
    const start: Record<Id, Frame> = {};
    selection.forEach((sid) => frames[sid] && (start[sid] = frames[sid]));
    const lock = !!slide?.elements.some((el) => start[el.id] && el.lockAspect);
    dragRef.current = { kind: "groupResize", start, box, handle, px: p.x, py: p.y, lock };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const startRotate = (e: React.PointerEvent, id: Id) => {
    e.stopPropagation();
    clearBrowserSelection();
    dragRef.current = { kind: "rotate", id, start: frames[id] };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  const onBackgroundDown = (e: React.PointerEvent) => {
    if (e.button !== 0 || tool !== "select") return;
    const s = editor();
    s.setEditingText(null);
    clearBrowserSelection();
    const p = toStage(e.clientX, e.clientY);
    const additive = e.shiftKey || e.ctrlKey;
    if (!additive) s.setSelection([]);
    dragRef.current = { kind: "marquee", x0: p.x, y0: p.y, x1: p.x, y1: p.y, additive, base: s.selection };
    viewportRef.current?.setPointerCapture(e.pointerId);
  };

  /**
   * 개체 두 번 클릭: 텍스트는 누른 자리에 커서를 두고 편집, 그림은 자르기, 표는 칸 편집.
   * 첫 번째 pointerdown 이 뷰포트에 포인터를 캡처하므로 dblclick 은 개체 대신 뷰포트로 온다.
   */
  const onDoubleClick = (e: React.MouseEvent) => {
    if (tool !== "select") return;
    const t = e.target as HTMLElement;
    // 편집기·레이어 안쪽의 두 번 클릭(단어 고르기 등)은 그쪽 몫
    if (t !== e.currentTarget && !t.closest(".sel-layer .hitbox")) return;
    const id = lastDownRef.current;
    const el = id ? slide?.elements.find((x) => x.id === id) : undefined;
    if (!el) return;
    e.stopPropagation();
    if (el.content.type === "text") editTextAt(el.id, e.clientX, e.clientY);
    else {
      clearBrowserSelection();
      if (el.content.type === "image") {
        activateTabForElement(el);
        if (!el.locked) useCrop.getState().start(el.id);
      } else if (el.content.type === "table") {
        activateTabForElement(el);
        startTableEditAt(el.id, toStage(e.clientX, e.clientY));
      } else if (el.content.type === "zoom") {
        activateTabForElement(el);
      } else {
        openObjectPane(el.content.type);
      }
    }
  };

  const single = selection.length === 1 ? selection[0] : null;
  const selFrames = selection.map((id) => frames[id]).filter(Boolean);
  const groupBox = selection.length > 1 && selFrames.length ? boundsOf(selFrames) : null;
  const groupLocked = !!slide?.elements.some((el) => el.locked && selection.includes(el.id));
  const handleSize = 9 / scale;

  const contentStyle: CSSProperties = {
    width: stageW,
    height: stageH,
    transform: `scale(${scale})`,
    left: offX,
    top: offY,
    visibility: scale > 0 ? "visible" : "hidden",
  };

  const hasDropFiles = (dt: DataTransfer | null) => !!dt && Array.from(dt.types ?? []).includes("Files");

  return (
    <div
      ref={viewportRef}
      className={`canvas-viewport${showRuler ? " with-ruler" : ""}`}
      onPointerDownCapture={() => (lastDownRef.current = null)}
      onPointerDown={onBackgroundDown}
      onDoubleClick={onDoubleClick}
      onPointerMove={onPointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onDragStart={(e) => {
        if (!(e.target as HTMLElement | null)?.closest?.(".text-editor, .tbl-edit, input, textarea")) e.preventDefault();
      }}
      onDragEnter={(e) => {
        if (!hasDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        dropDepthRef.current++;
        setDropActive(true);
      }}
      onDragOver={(e) => {
        if (!hasDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "copy";
      }}
      onDragLeave={(e) => {
        if (!hasDropFiles(e.dataTransfer)) return;
        dropDepthRef.current = Math.max(0, dropDepthRef.current - 1);
        if (dropDepthRef.current === 0) setDropActive(false);
      }}
      onDrop={(e) => {
        if (!hasDropFiles(e.dataTransfer)) return;
        e.preventDefault();
        dropDepthRef.current = 0;
        setDropActive(false);
        const files = Array.from(e.dataTransfer.files);
        if (files.length) void insertDroppedFiles(files, toStage(e.clientX, e.clientY));
      }}
      onContextMenu={(e) => {
        if (tool !== "select" || editingTextId) return;
        e.preventDefault();
        openMenu({ x: e.clientX, y: e.clientY, items: slideMenu() });
      }}
      data-tool={tool}
    >
      {runtimeCss && <style>{runtimeCss}</style>}
      {docStylesheet.trim() && <style>{scopeStylesheet(docStylesheet)}</style>}
      <div className="canvas-inner" style={{ width: innerW, height: innerH }}>
        {showRuler && scale > 0 && <Rulers left={offX} top={offY} scale={scale} w={stageW} h={stageH} />}
        <div className="canvas-stage" style={contentStyle}>
          <div ref={contentRef} className={`slide-render${previewClasses(doc, bp)}`} key={slideId ?? ""} dangerouslySetInnerHTML={{ __html: slideHtml }} />
          {showGrid && <div className="canvas-grid" />}

          <div className="sel-layer" style={{ pointerEvents: tool === "select" ? undefined : "none" }}>
            {paintOrder(slide).filter((el) => !el.hidden).map((el) => {
              const f = frames[el.id];
              const isSel = selection.includes(el.id);
              return (
                <div
                  key={el.id}
                  className={`hitbox${isSel ? " is-selected" : ""}${el.locked ? " is-locked" : ""}`}
                  style={frameStyle(f)}
                  onPointerDown={(e) => startMove(e, el.id)}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    const s = editor();
                    if (!s.selection.includes(el.id)) s.setSelection(expandToGroups(slide, [el.id]));
                    openMenu({ x: e.clientX, y: e.clientY, items: objectMenu(el) });
                  }}
                >
                  {isSel && <div className="sel-outline" style={{ borderWidth: 1.5 / scale }} />}
                  {isSel && el.locked && (
                    <div className="lock-badge" title="잠긴 개체 (우클릭 메뉴에서 잠금 해제)" style={{ transform: `scale(${1 / scale})` }}>
                      <Lock size={12} />
                    </div>
                  )}
                  {single === el.id && editingTextId !== el.id && !el.locked && cropId !== el.id && pointEditId !== el.id && (
                    <>
                      {HANDLES.map((h) => (
                        <div
                          key={`${h.dx}${h.dy}`}
                          className="handle"
                          style={{
                            width: handleSize,
                            height: handleSize,
                            left: `calc(${(h.dx + 1) * 50}% - ${handleSize / 2}px)`,
                            top: `calc(${(h.dy + 1) * 50}% - ${handleSize / 2}px)`,
                            cursor: h.cursor,
                            borderWidth: 1 / scale,
                          }}
                          onPointerDown={(e) => startResize(e, el.id, h)}
                        />
                      ))}
                      <div
                        className="rot-handle"
                        title="회전 (Shift: 15° 단위)"
                        style={{ width: handleSize * 1.4, height: handleSize * 1.4, top: -28 / scale, left: `calc(50% - ${(handleSize * 1.4) / 2}px)`, borderWidth: 1 / scale }}
                        onPointerDown={(e) => startRotate(e, el.id)}
                      />
                    </>
                  )}
                </div>
              );
            })}
            {groupBox && (
              <div className="group-box" style={{ ...frameStyle({ ...groupBox, rotation: 0 }), borderWidth: 1 / scale }}>
                {!editingTextId &&
                  !groupLocked &&
                  HANDLES.map((h) => (
                    <div
                      key={`${h.dx}${h.dy}`}
                      className="handle"
                      style={{
                        width: handleSize,
                        height: handleSize,
                        left: `calc(${(h.dx + 1) * 50}% - ${handleSize / 2}px)`,
                        top: `calc(${(h.dy + 1) * 50}% - ${handleSize / 2}px)`,
                        cursor: h.cursor,
                        borderWidth: 1 / scale,
                        pointerEvents: "auto",
                      }}
                      onPointerDown={(e) => startGroupResize(e, { ...groupBox, rotation: 0 }, h)}
                    />
                  ))}
              </div>
            )}
            {marquee && <div className="marquee" style={{ ...frameStyle({ ...marquee, rotation: 0 }), borderWidth: 1 / scale }} />}
            {guides.v.map((x) => (
              <div key={`v${x}`} className="guide guide-v" style={{ left: x, width: 1 / scale }} />
            ))}
            {guides.h.map((y) => (
              <div key={`h${y}`} className="guide guide-h" style={{ top: y, height: 1 / scale }} />
            ))}
          </div>

          {editingTextId && slide?.elements.find((e) => e.id === editingTextId) && (
            <TextEditor element={slide.elements.find((e) => e.id === editingTextId)!} />
          )}

          {canvasLayers.map(({ id, Component }) => (
            <Component key={id} scale={scale} toStage={toStage} frames={frames} stage={{ w: stageW, h: stageH }} renderRoot={renderRoot} />
          ))}
        </div>
      </div>
      {menu && <ContextMenu {...menu} onClose={closeMenu} />}
      <CanvasDialogs />
      {dropActive && <div className="canvas-drop-hint">그림·비디오·오디오 파일을 놓아 삽입</div>}
    </div>
  );
}

/** 스테이지 위·왼쪽 눈금자 (스테이지 px 기준 눈금, 100px마다 숫자) */
function Rulers({ left, top, scale, w, h }: { left: number; top: number; scale: number; w: number; h: number }) {
  const major = scale < 0.3 ? 200 : 100;
  const ticks = (len: number) => Array.from({ length: Math.floor(len / major) + 1 }, (_, i) => i * major);
  const minor = (major / 4) * scale;
  return (
    <>
      <div
        className="ruler ruler-h"
        style={{ left, top: top - 20, width: w * scale, backgroundSize: `${minor}px 100%` }}
      >
        {ticks(w).map((v) => (
          <span key={v} style={{ left: v * scale }}>
            {v}
          </span>
        ))}
      </div>
      <div
        className="ruler ruler-v"
        style={{ left: left - 20, top, height: h * scale, backgroundSize: `100% ${minor}px` }}
      >
        {ticks(h).map((v) => (
          <span key={v} style={{ top: v * scale }}>
            {v}
          </span>
        ))}
      </div>
    </>
  );
}

function frameStyle(f: Frame): CSSProperties {
  return {
    left: f.x,
    top: f.y,
    width: f.w,
    height: f.h,
    transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined,
  };
}


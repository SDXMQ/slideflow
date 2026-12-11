import { useEffect, useLayoutEffect, useRef, type CSSProperties } from "react";
import { useEditor } from "../../editor/store.ts";
import { findElement } from "../../editor/objects.ts";
import { imageSrc, isImage, useCrop } from "../../editor/picture.ts";
import type { Frame, ImageCrop } from "../../model.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";

/** 자르기 핸들: 변·모서리 (dx, dy = -1 왼쪽/위, 1 오른쪽/아래) */
const CROP_HANDLES = [
  { dx: -1, dy: -1, cursor: "nwse-resize" },
  { dx: 0, dy: -1, cursor: "ns-resize" },
  { dx: 1, dy: -1, cursor: "nesw-resize" },
  { dx: 1, dy: 0, cursor: "ew-resize" },
  { dx: 1, dy: 1, cursor: "nwse-resize" },
  { dx: 0, dy: 1, cursor: "ns-resize" },
  { dx: -1, dy: 1, cursor: "nesw-resize" },
  { dx: -1, dy: 0, cursor: "ew-resize" },
];

const rot = (x: number, y: number, deg: number) => {
  const a = (deg * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  return { x: x * c - y * s, y: x * s + y * c };
};

/** frame 기준 좌표의 원본 그림 사각형 */
function sourceRect(f: Frame, c: ImageCrop) {
  const sw = f.w / Math.max(0.02, 1 - c.left - c.right);
  const sh = f.h / Math.max(0.02, 1 - c.top - c.bottom);
  return { x: -c.left * sw, y: -c.top * sh, w: sw, h: sh };
}

/** 원본 사각형(f 기준 좌표)은 그대로 두고 상자 [x0..x1]×[y0..y1] 로 자른 새 frame·자르기 */
function cropBox(f: Frame, src: { x: number; y: number; w: number; h: number }, x0: number, y0: number, x1: number, y1: number) {
  const crop: ImageCrop = {
    left: (x0 - src.x) / src.w,
    right: (src.x + src.w - x1) / src.w,
    top: (y0 - src.y) / src.h,
    bottom: (src.y + src.h - y1) / src.h,
  };
  const w = x1 - x0;
  const h = y1 - y0;
  const off = rot((x0 + x1) / 2 - f.w / 2, (y0 + y1) / 2 - f.h / 2, f.rotation);
  const cx = f.x + f.w / 2 + off.x;
  const cy = f.y + f.h / 2 + off.y;
  return { frame: { ...f, x: cx - w / 2, y: cy - h / 2, w, h }, crop };
}

/**
 * 그림 자르기 모드. 원본 전체를 흐리게 보이고, 검은 핸들로 자를 곳을 정한다.
 * 그림을 끌면 자를 자리 안에서 그림이 움직인다. Enter·Esc 나 그림 밖을 누르면 적용.
 */
function CropLayer({ scale, toStage }: CanvasLayerProps) {
  const elementId = useCrop((s) => s.elementId);
  const frame = useCrop((s) => s.frame);
  const crop = useCrop((s) => s.crop);
  const exists = useEditor((s) => (elementId ? !!findElement(elementId) && s.selection.includes(elementId) : false));
  const slideHtml = useEditor((s) => (s.currentSlideId ? s.slideHtml[s.currentSlideId] : ""));
  const rootRef = useRef<HTMLDivElement>(null);

  // 그림이 사라지거나 선택이 바뀌면 적용하고 끝
  useEffect(() => {
    if (elementId && !exists) void useCrop.getState().finish();
  }, [elementId, exists]);

  // 렌더본 숨기기
  useLayoutEffect(() => {
    if (!elementId) return;
    const node = document.querySelector<HTMLElement>(`.slide-render [data-el-id="${CSS.escape(elementId)}"]`);
    if (node) node.style.visibility = "hidden";
    return () => {
      if (node) node.style.visibility = "";
    };
  }, [elementId, slideHtml]);

  // Enter·Esc 적용, 밖을 누르면 적용 (리본·팝오버는 제외: 그림 서식 명령을 쓰는 중)
  useEffect(() => {
    if (!elementId) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Enter" || e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        void useCrop.getState().finish();
      }
    };
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || rootRef.current?.contains(t) || t.closest(".ribbon, .popover, .tabbar")) return;
      void useCrop.getState().finish();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
    };
  }, [elementId]);

  const el = elementId ? findElement(elementId) : undefined;
  if (!elementId || !frame || !crop || !isImage(el)) return null;
  const src = imageSrc(elementId);
  const s = sourceRect(frame, crop);

  /** 끌기 시작: 시작 값 기준으로 매번 다시 계산 */
  const drag = (e: React.PointerEvent, h: { dx: number; dy: number } | null) => {
    if (e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();
    const f0 = frame;
    const s0 = sourceRect(frame, crop);
    const p0 = toStage(e.clientX, e.clientY);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const min = 8;
    const move = (ev: PointerEvent) => {
      const p = toStage(ev.clientX, ev.clientY);
      const d = rot(p.x - p0.x, p.y - p0.y, -f0.rotation);
      let x0 = 0;
      let y0 = 0;
      let x1 = f0.w;
      let y1 = f0.h;
      let src = s0;
      if (h) {
        if (h.dx < 0) x0 = Math.min(x1 - min, d.x);
        if (h.dx > 0) x1 = Math.max(x0 + min, f0.w + d.x);
        if (h.dy < 0) y0 = Math.min(y1 - min, d.y);
        if (h.dy > 0) y1 = Math.max(y0 + min, f0.h + d.y);
      } else {
        // 그림 옮기기: 그림이 자를 자리를 덮고 있으면 빈 곳이 생기지 않게 막는다
        const clamp = (v: number, size: number, box: number) => (size >= box ? Math.max(box - size, Math.min(0, v)) : v);
        src = { ...s0, x: clamp(s0.x + d.x, s0.w, f0.w), y: clamp(s0.y + d.y, s0.h, f0.h) };
      }
      const next = cropBox(f0, src, x0, y0, x1, y1);
      useCrop.getState().set(next.frame, next.crop);
    };
    const up = () => {
      target.removeEventListener("pointermove", move);
      target.removeEventListener("pointerup", up);
      target.removeEventListener("pointercancel", up);
    };
    target.addEventListener("pointermove", move);
    target.addEventListener("pointerup", up);
    target.addEventListener("pointercancel", up);
  };

  const box: CSSProperties = {
    position: "absolute",
    left: frame.x,
    top: frame.y,
    width: frame.w,
    height: frame.h,
    transform: frame.rotation ? `rotate(${frame.rotation}deg)` : undefined,
    zIndex: 150,
    pointerEvents: "auto",
  };
  const imgStyle: CSSProperties = { position: "absolute", left: s.x, top: s.y, width: s.w, height: s.h, maxWidth: "none", objectFit: "fill" };
  const len = 18 / scale;
  const thick = 5 / scale;

  return (
    <div ref={rootRef} className="crop-edit" style={box} onDoubleClick={(e) => (e.stopPropagation(), void useCrop.getState().finish())}>
      {src && <img className="crop-ghost" src={src} alt="" draggable={false} style={imgStyle} onPointerDown={(e) => drag(e, null)} />}
      <div className="crop-window" style={{ outlineWidth: 1 / scale }} onPointerDown={(e) => drag(e, null)}>
        {src && <img src={src} alt="" draggable={false} style={imgStyle} />}
      </div>
      {CROP_HANDLES.map((h) => {
        const corner = h.dx !== 0 && h.dy !== 0;
        const w = h.dx === 0 ? len : corner ? len : thick;
        const hh = h.dy === 0 ? len : corner ? len : thick;
        const st: CSSProperties = {
          width: w,
          height: hh,
          left: h.dx < 0 ? -thick / 2 : h.dx > 0 ? `calc(100% - ${w - thick / 2}px)` : `calc(50% - ${w / 2}px)`,
          top: h.dy < 0 ? -thick / 2 : h.dy > 0 ? `calc(100% - ${hh - thick / 2}px)` : `calc(50% - ${hh / 2}px)`,
          cursor: h.cursor,
          borderWidth: corner ? thick : 0,
        };
        return <div key={`${h.dx}${h.dy}`} className={`crop-handle${corner ? " is-corner" : ""}`} data-dx={h.dx} data-dy={h.dy} style={st} onPointerDown={(e) => drag(e, h)} />;
      })}
    </div>
  );
}

const layer: CanvasLayerDef = { id: "crop", order: 125, Component: CropLayer };
export default layer;

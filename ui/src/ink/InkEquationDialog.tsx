import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Eraser, X } from "lucide-react";
import { batch, newElement } from "../editor/actions.ts";
import { insertEquation, openObjectPane } from "../editor/objects.ts";
import { currentSlide, editor, selectedElements } from "../editor/store.ts";
import type { Command, Frame } from "../model.ts";
import { inkPath, inkStageStrokes, type Pt } from "./geometry.ts";
import { recognizeInkEquation } from "./recognize.ts";

const PAD_SNIPPETS: [string, string][] = [
  ["a/b", "\\frac{a}{b}"],
  ["√x", "\\sqrt{x}"],
  ["x²", "x^2"],
  ["∑", "\\sum_{i=1}^{n} "],
  ["∫", "\\int_{a}^{b} "],
  ["π", "\\pi "],
  ["±", "\\pm "],
  ["=", " = "],
];

/** 잉크 → 수식 변환 대화상자 (선택된 잉크 자동 인식 또는 미니 패드 직접 필기 → LaTeX 수식 삽입) */
export function InkEquationDialog({ onClose }: { onClose: () => void }) {
  const initialSelection = useMemo(() => {
    const inks = selectedElements().filter((e) => e.content.type === "ink");
    const strokes = inks.flatMap((el) => inkStageStrokes(el).map((s) => s.pts));
    return { inks, strokes };
  }, []);

  const hasSelectedInk = initialSelection.inks.length > 0;
  const [padStrokes, setPadStrokes] = useState<Pt[][]>([]);
  const [livePts, setLivePts] = useState<Pt[]>([]);
  const [latex, setLatex] = useState(() =>
    hasSelectedInk ? recognizeInkEquation(initialSelection.strokes) || "x = a + b" : "",
  );
  const svgRef = useRef<SVGSVGElement>(null);
  const drawingRef = useRef(false);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const toPadPt = (e: React.PointerEvent<SVGSVGElement>): Pt => {
    const r = e.currentTarget.getBoundingClientRect();
    return [Math.round(e.clientX - r.left), Math.round(e.clientY - r.top)];
  };

  const onPadDown = (e: React.PointerEvent<SVGSVGElement>) => {
    if (e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    setLivePts([toPadPt(e)]);
  };

  const onPadMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drawingRef.current) return;
    const p = toPadPt(e);
    setLivePts((prev) => {
      const last = prev[prev.length - 1];
      if (last && Math.hypot(p[0] - last[0], p[1] - last[1]) < 2) return prev;
      return [...prev, p];
    });
  };

  const onPadUp = () => {
    if (!drawingRef.current) return;
    drawingRef.current = false;
    if (livePts.length >= 2) {
      const next = [...padStrokes, livePts];
      setPadStrokes(next);
      const rec = recognizeInkEquation(next);
      if (rec) setLatex(rec);
    }
    setLivePts([]);
  };

  const apply = async () => {
    const clean = latex.trim();
    if (!clean) return;
    const slide = currentSlide();
    if (hasSelectedInk && slide) {
      const ids = initialSelection.inks.map((el) => el.id);
      let minX = Infinity;
      let minY = Infinity;
      let maxX = -Infinity;
      let maxY = -Infinity;
      for (const el of initialSelection.inks) {
        minX = Math.min(minX, el.frame.x);
        minY = Math.min(minY, el.frame.y);
        maxX = Math.max(maxX, el.frame.x + el.frame.w);
        maxY = Math.max(maxY, el.frame.y + el.frame.h);
      }
      const frame: Frame = {
        x: Math.round(minX),
        y: Math.round(minY),
        w: Math.max(300, Math.round(maxX - minX + 40)),
        h: Math.max(120, Math.round(maxY - minY + 30)),
        rotation: 0,
      };
      const before = new Set(slide.elements.map((e) => e.id));
      const cmds: Command[] = [
        ...ids.map((elementId): Command => ({ type: "deleteElement", elementId })),
        {
          type: "insertElement",
          slideId: slide.id,
          element: { ...newElement({ type: "equation", latex: clean, fontSize: 56, align: "center" }, frame), id: "" },
        },
      ];
      const ok = await editor().apply(batch(cmds));
      if (ok) {
        const added = currentSlide()?.elements.find((e) => !before.has(e.id));
        if (added) editor().setSelection([added.id]);
        openObjectPane("equation");
      }
    } else {
      await insertEquation(clean);
    }
    onClose();
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal ink-eq-modal" role="dialog" aria-label="잉크를 수식으로">
        <div className="ins-modal-title">
          <span>잉크를 수식으로</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>

        <div className="ins-modal-body ink-eq-body">
          {!hasSelectedInk && (
            <>
              <div className="ink-eq-pad-head">
                <span>여기에 수식 기호(+, -, =, 분수)를 그리세요</span>
                <button
                  type="button"
                  className="ins-btn"
                  onClick={() => {
                    setPadStrokes([]);
                    setLatex("");
                  }}
                >
                  <Eraser size={13} /> 지우기
                </button>
              </div>
              <svg
                ref={svgRef}
                className="ink-eq-pad"
                viewBox="0 0 420 150"
                onPointerDown={onPadDown}
                onPointerMove={onPadMove}
                onPointerUp={onPadUp}
                onPointerCancel={onPadUp}
              >
                {padStrokes.map((s, i) => (
                  <path key={i} d={inkPath(s)} fill="none" stroke="#111827" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                ))}
                {livePts.length > 0 && (
                  <path d={inkPath(livePts)} fill="none" stroke="#2563eb" strokeWidth={2.5} strokeLinecap="round" strokeLinejoin="round" />
                )}
              </svg>
            </>
          )}

          {hasSelectedInk && (
            <div className="ink-eq-note">선택한 잉크 {initialSelection.inks.length}개를 수식 개체로 바꿉니다.</div>
          )}

          <label className="ink-eq-field">
            <span>LaTeX 수식</span>
            <input
              className="ins-text ins-wide"
              value={latex}
              placeholder="예: \frac{a}{b}, a^2 + b^2 = c^2"
              onChange={(e) => setLatex(e.target.value)}
            />
          </label>

          <div className="ink-eq-snippets">
            {PAD_SNIPPETS.map(([label, snip]) => (
              <button
                key={label}
                type="button"
                className="ins-btn"
                onClick={() => setLatex((v) => `${v}${snip}`)}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" disabled={!latex.trim()} onClick={() => void apply()}>
            {hasSelectedInk ? "변환" : "삽입"}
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

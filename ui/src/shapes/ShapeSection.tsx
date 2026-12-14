import { useEffect, useState } from "react";
import { applyToSelection } from "../editor/actions.ts";
import { hasBackend } from "../ipc.ts";
import type { Command, Content, Element } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ShapeGallery } from "../ribbon/insert/shapes.tsx";
import { canEditPoints, canMerge, MERGE_OPS, mergeSelection, usePointEdit } from "../editor/pointEdit.ts";
import { CSS_SHAPES, angleIndexes, shapeGeom, shapeName, valueRange, type ShapeGeom } from "./catalog.ts";

type ShapeContent = Extract<Content, { type: "shape" }>;

/** 선택한 도형마다 내용을 바꾼다 (도형이 아닌 개체는 건너뜀) */
function setShapes(fn: (c: ShapeContent) => ShapeContent) {
  return applyToSelection((el) => (el.content.type === "shape" ? ({ type: "setContent", elementId: el.id, content: fn(el.content) } as Command) : null));
}

/**
 * 서식 창 "도형" 칸: 모양 바꾸기, 뒤집기, 조절값 숫자 입력.
 * 조절값은 캔버스 노란 점과 같은 값이다. 비율 값은 %, 각도는 ° 로 보여 준다.
 */
export function ShapeSection({ els }: { els: Element[] }) {
  const shapes = els.filter((e) => e.content.type === "shape");
  const one = els.length === 1 && shapes.length === 1 ? shapes[0] : undefined;
  const c = one?.content as ShapeContent | undefined;
  const [geom, setGeom] = useState<ShapeGeom | null>(null);
  const [picking, setPicking] = useState(false);
  const key = one && c ? JSON.stringify([one.id, c.shape, c.adjust ?? [], one.frame.w, one.frame.h]) : "";

  useEffect(() => {
    setGeom(null);
    if (!one || !c || !hasBackend || CSS_SHAPES.has(c.shape)) return;
    let live = true;
    shapeGeom(c.shape, c.adjust ?? [], false, false, one.frame.w, one.frame.h)
      .then((g) => live && setGeom(g))
      .catch(() => {});
    return () => {
      live = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  const editable = els.length === 1 && canEditPoints(els[0]) ? els[0] : undefined;
  const mergeable = canMerge(els);
  if (!shapes.length && !editable && !mergeable) return null;
  const angles = geom ? angleIndexes(geom) : new Set<number>();
  const setValue = (i: number, x: number) => {
    if (!geom || !c) return;
    const v = [...geom.v];
    v[i] = x;
    void setShapes((s) => ({ ...s, adjust: v }));
  };

  return (
    <fieldset className="bg-kinds">
      <legend>도형{c ? `: ${shapeName(c.shape)}` : editable?.content.type === "path" ? ": 자유형" : ""}</legend>
      {(editable || mergeable) && (
        <div className="bg-row">
          {editable && (
            <button type="button" className="fmt-btn" title="꼭짓점·곡선 핸들을 직접 끌어 모양 고치기" onClick={() => void usePointEdit.getState().start(editable.id)}>
              점 편집
            </button>
          )}
          {mergeable &&
            MERGE_OPS.map(([op, name]) => (
              <button key={op} type="button" className="fmt-btn" title={`도형 병합: ${name} (첫 번째로 고른 도형의 서식을 따른다)`} onClick={() => void mergeSelection(op)}>
                {name}
              </button>
            ))}
        </div>
      )}
      {shapes.length > 0 && (
        <div className="bg-row">
          <button type="button" className="fmt-btn" onClick={() => setPicking((p) => !p)} aria-expanded={picking}>
            도형 모양 변경
          </button>
          <button type="button" className="fmt-btn" title="좌우 뒤집기" onClick={() => void setShapes((s) => ({ ...s, flipH: !s.flipH }))}>
            ↔ 좌우 뒤집기
          </button>
          <button type="button" className="fmt-btn" title="상하 뒤집기" onClick={() => void setShapes((s) => ({ ...s, flipV: !s.flipV }))}>
            ↕ 상하 뒤집기
          </button>
        </div>
      )}
      {picking && (
        <ShapeGallery
          current={c?.shape}
          onPick={(shape) => {
            setPicking(false);
            // 조절값은 도형마다 뜻이 다르므로 바꾸면 기본값으로
            void setShapes((s) => ({ ...s, shape, adjust: [] }));
          }}
        />
      )}
      {geom && geom.v.length > 0 && (
        <>
          <div className="fmt-grid">
            {geom.v.map((x, i) => {
              const [lo, hi] = valueRange(geom, i);
              const deg = angles.has(i);
              return (
                <RibbonNumber
                  key={i}
                  label={deg ? `각도 ${i + 1}` : `조절 ${i + 1}`}
                  value={deg ? Math.round(x * 10) / 10 : Math.round(x * 1000) / 10}
                  min={deg ? lo : lo * 100}
                  max={deg ? hi : hi * 100}
                  step={deg ? 1 : 0.5}
                  suffix={deg ? "°" : "%"}
                  onCommit={(n) => setValue(i, deg ? n : n / 100)}
                />
              );
            })}
          </div>
          <div className="bg-row">
            <button type="button" className="fmt-btn" disabled={!c?.adjust?.length} onClick={() => void setShapes((s) => ({ ...s, adjust: [] }))}>
              조절값 기본으로
            </button>
            <span className="bg-muted">캔버스의 노란 점을 끌어도 바뀝니다.</span>
          </div>
        </>
      )}
    </fieldset>
  );
}

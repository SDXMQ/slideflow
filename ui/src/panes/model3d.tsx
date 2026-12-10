import { useEffect, useRef, useState } from "react";
import { model3dApi, modelAsset, modelBytes, setModelView, type ModelView } from "../editor/model3d.ts";
import { useSelectedObject } from "../editor/objects.ts";
import { RibbonNumber } from "../ribbon/components.tsx";
import { ColorField } from "./background.tsx";
import type { PaneDef } from "./registry.ts";

/**
 * 3D 모델 창: 미리보기를 끌어 각도를 정하고(놓으면 슬라이드의 정지 그림도 바뀐다),
 * 확대, 슬라이드 쇼에서 저절로 돌기·끌어서 돌려 보기를 고른다.
 */
function Model3dPane() {
  const el = useSelectedObject("model3d");
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<ModelView | null>(null);
  const [angle, setAngle] = useState({ yaw: 30, pitch: 15 });
  const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");
  const m = el?.content;
  /** 끌기 중인 각도 (dragRotate 가 직접 바꾼다) */
  const drag = useRef({ yaw: 30, pitch: 15 });

  // 다른 모델을 고르거나 밖에서 바뀌면(Undo 등) 미리보기 각도를 맞춘다
  useEffect(() => {
    if (!m) return;
    drag.current.yaw = m.yaw;
    drag.current.pitch = m.pitch;
    setAngle({ yaw: m.yaw, pitch: m.pitch });
  }, [m?.yaw, m?.pitch, el?.id]);

  // 미리보기 보기 만들기 (모델이나 색이 바뀔 때만)
  useEffect(() => {
    const host = hostRef.current;
    const api = model3dApi();
    if (!host || !m || !api) return;
    let alive = true;
    let undo: (() => void) | null = null;
    setStatus("loading");
    const asset = modelAsset(m.assetId);
    (async () => {
      const bytes = await modelBytes(m.assetId);
      const scene = await api.parse(bytes, asset?.mime ?? "model/gltf-binary");
      if (!alive) return;
      host.replaceChildren();
      const canvas = document.createElement("canvas");
      canvas.className = "m3d-canvas";
      host.appendChild(canvas);
      const r = host.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(r.width * dpr);
      canvas.height = Math.round(r.height * dpr);
      const made = api.createView(canvas, scene, { color: m.color });
      if (!made) throw new Error("그릴 수 없음");
      viewRef.current = made.view;
      const state = drag.current;
      made.view.draw(state.yaw, state.pitch, zoomRef.current);
      undo = api.dragRotate(made.canvas, state, (s) => setAngle({ yaw: s.yaw, pitch: s.pitch }));
      made.canvas.addEventListener("pointerup", () => commitRef.current({ yaw: Math.round(state.yaw) % 360, pitch: Math.round(state.pitch) }));
      setStatus("ready");
    })().catch(() => alive && setStatus("failed"));
    return () => {
      alive = false;
      undo?.();
      viewRef.current?.dispose();
      viewRef.current = null;
      host.replaceChildren();
    };
  }, [el?.id, m?.assetId, m?.color]);

  const zoomRef = useRef(m?.zoom ?? 1);
  zoomRef.current = m?.zoom ?? 1;
  const commitRef = useRef((patch: { yaw: number; pitch: number }) => {
    void patch;
  });
  commitRef.current = (patch) => {
    if (el && (patch.yaw !== m?.yaw || patch.pitch !== m?.pitch)) void setModelView(el.id, patch);
  };

  useEffect(() => {
    viewRef.current?.draw(angle.yaw, angle.pitch, m?.zoom ?? 1);
  }, [angle, m?.zoom]);

  if (!el || !m) return <div className="bg-pane bg-muted">3D 모델을 선택하면 보기를 바꿀 수 있습니다. 삽입 탭의 3D 모델에서 넣을 수 있습니다.</div>;

  return (
    <div className="bg-pane">
      <fieldset className="bg-kinds">
        <legend>보기</legend>
        <div className="m3d-preview" ref={hostRef} />
        <p className="bg-muted chart-hint">
          {status === "loading" ? "모델을 읽는 중…" : status === "failed" ? "이 모델은 미리보기를 그리지 못했습니다." : "끌어서 각도를 정하면 슬라이드의 정지 그림도 바뀝니다."}
        </p>
        <div className="fmt-grid">
          <RibbonNumber label="좌우" value={Math.round(angle.yaw)} min={-360} max={360} suffix="°" onCommit={(yaw) => setModelView(el.id, { yaw })} />
          <RibbonNumber label="위아래" value={Math.round(angle.pitch)} min={-89} max={89} suffix="°" onCommit={(pitch) => setModelView(el.id, { pitch })} />
        </div>
        <label className="bg-row">
          <span>확대</span>
          <input type="range" min={0.3} max={3} step={0.05} defaultValue={m.zoom} key={`${el.id}-${m.zoom}`} onChange={(e) => viewRef.current?.draw(angle.yaw, angle.pitch, Number(e.target.value))} onPointerUp={(e) => setModelView(el.id, { zoom: Number((e.target as HTMLInputElement).value) })} onKeyUp={(e) => setModelView(el.id, { zoom: Number((e.target as HTMLInputElement).value) })} />
        </label>
        <div className="bg-row">
          <span>모델 색</span>
          <ColorField value={m.color ?? "#cccccf"} onCommit={(color) => setModelView(el.id, { color })} />
        </div>
        <p className="bg-muted chart-hint">모델 색은 재질 색이 없는 모델(STL 등)에만 쓰입니다.</p>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>슬라이드 쇼</legend>
        <label>
          <input type="checkbox" checked={m.autoRotate} onChange={(e) => setModelView(el.id, { autoRotate: e.target.checked })} /> 저절로 돌기
        </label>
        {m.autoRotate && (
          <RibbonNumber label="초당 회전" value={m.rotateSpeed} min={-720} max={720} suffix="°" onCommit={(rotateSpeed) => setModelView(el.id, { rotateSpeed })} />
        )}
        <label>
          <input type="checkbox" checked={m.interactive} onChange={(e) => setModelView(el.id, { interactive: e.target.checked })} /> 끌어서 돌려 보기
        </label>
        <p className="bg-muted chart-hint">GPU 없는 PC 에서는 간단한 방식으로 그리고, 너무 큰 모델은 정지 그림을 보여 줍니다.</p>
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "model3d", title: "3D 모델", Component: Model3dPane, width: 300 };
export default pane;

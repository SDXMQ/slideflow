import { useEffect, useState } from "react";
import {
  componentName,
  componentOf,
  detachInstance,
  goToMain,
  instanceRootOf,
  listComponents,
  makeComponent,
  OVERRIDE_LABEL,
  placeInstance,
  renameComponent,
  resetOverrides,
  unmakeComponent,
} from "../editor/components.ts";
import { useCurrentSlide, useEditor, useSelectedElements } from "../editor/store.ts";
import type { Element } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 컴포넌트 창 (프론트엔드 모드): 선택한 개체를 원본 컴포넌트로 만들고, 인스턴스를 넣고,
 * 인스턴스의 원본으로 가거나 재정의를 지우거나 분리한다. 원본을 고치면 인스턴스가 따라 바뀐다.
 */

function MainSection({ el }: { el: Element }) {
  const comp = componentOf(el);
  const [name, setName] = useState(comp?.type === "main" ? comp.name : "");
  useEffect(() => setName(comp?.type === "main" ? comp.name : ""), [el.id, comp]);
  if (comp?.type !== "main") return null;
  return (
    <fieldset className="bg-kinds">
      <legend>원본 컴포넌트</legend>
      <label className="web-field">
        <span>이름</span>
        <input
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name.trim() !== comp.name && void renameComponent(el, name)}
          onKeyDown={(e) => {
            if (e.key === "Enter") void renameComponent(el, name);
            e.stopPropagation();
          }}
        />
      </label>
      <span className="bg-muted">이 개체를 고치면 모든 인스턴스가 따라 바뀝니다.</span>
      <div className="bg-row">
        <button type="button" className="fmt-btn" onClick={() => void placeInstance(el.id)}>
          인스턴스 넣기
        </button>
        <button type="button" className="fmt-btn" onClick={() => void unmakeComponent(el)} title="원본 표시만 지웁니다. 개체와 인스턴스는 그대로 남아요">
          컴포넌트 해제
        </button>
      </div>
    </fieldset>
  );
}

function InstanceSection({ el, root }: { el: Element; root: Element }) {
  const doc = useEditor((s) => s.doc);
  const rootComp = componentOf(root);
  const comp = componentOf(el);
  if (rootComp?.type !== "instance") return null;
  const name = componentName(doc, rootComp.main);
  const overrides = comp && comp.type !== "main" ? (comp.overrides ?? []) : [];
  return (
    <fieldset className="bg-kinds">
      <legend>{el.id === root.id ? "인스턴스" : "인스턴스 안 부품"}</legend>
      <span>원본: {name ?? "없음 (원본이 지워졌어요)"}</span>
      {overrides.length > 0 ? (
        <span className="bg-muted">직접 고친 것: {overrides.map((o) => OVERRIDE_LABEL[o]).join(", ")} (원본을 따르지 않아요)</span>
      ) : (
        <span className="bg-muted">원본과 같아요. 여기서 고친 속성만 원본을 따르지 않게 됩니다.</span>
      )}
      <div className="bg-row">
        <button type="button" className="fmt-btn" disabled={!name} onClick={() => goToMain(rootComp.main)}>
          원본으로 가기
        </button>
        <button type="button" className="fmt-btn" onClick={() => void resetOverrides(root.id)} title="인스턴스 전체를 원본과 같게 되돌립니다">
          재정의 지우기
        </button>
        <button type="button" className="fmt-btn" onClick={() => void detachInstance(root.id)} title="원본과의 연결을 끊고 보통 개체로 만듭니다">
          분리
        </button>
      </div>
    </fieldset>
  );
}

function ComponentsPane() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const els = useSelectedElements();
  const el = els.length === 1 ? els[0] : null;
  const comps = listComponents(doc);
  const root = el && slide ? instanceRootOf(slide.elements, el.id) : undefined;
  const plain = el && !componentOf(el) && !root;

  return (
    <div className="bg-pane web-pane">
      {!el && <span className="bg-muted">{els.length > 1 ? "여러 개를 하나로 만들려면 먼저 프레임으로 묶으세요." : "개체를 선택하면 컴포넌트로 만들 수 있어요."}</span>}
      {plain && (
        <div className="bg-row">
          <button type="button" className="fmt-btn" onClick={() => void makeComponent(el)} title="이 개체(프레임이면 안의 개체까지)를 재사용할 원본으로 만듭니다">
            컴포넌트로 만들기
          </button>
        </div>
      )}
      {el && <MainSection el={el} />}
      {el && root && <InstanceSection el={el} root={root} />}
      <fieldset className="bg-kinds">
        <legend>이 문서의 컴포넌트</legend>
        {comps.length === 0 && <span className="bg-muted">아직 없어요.</span>}
        {comps.map((c) => (
          <div key={c.id} className="bg-row">
            <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis" }}>◆ {c.name}</span>
            <button type="button" className="fmt-btn" style={{ flex: "none" }} onClick={() => void placeInstance(c.id)}>
              넣기
            </button>
            <button type="button" className="fmt-btn" style={{ flex: "none" }} onClick={() => goToMain(c.id)}>
              원본
            </button>
          </div>
        ))}
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "components", title: "컴포넌트", Component: ComponentsPane, width: 300, level: "frontend" };
export default pane;

import { Plus, Trash2 } from "lucide-react";
import { useAnimRec } from "../animation/record.ts";
import { elementLabel, PRESETS } from "../animation/sequence.ts";
import { useCurrentSlide, useEditor, useSelectedElements } from "../editor/store.ts";
import { ACTION_LABEL, defaultAction, insertQuiz, insertTabs, isHandlerName, setInteractions } from "../interaction/interact.ts";
import type { AnimPreset, Interaction, InteractionAction, InteractionTrigger } from "../model.ts";
import { RibbonSelect } from "../ribbon/components.tsx";
import type { PaneDef } from "./registry.ts";

const TRIGGERS: { value: InteractionTrigger; label: string }[] = [
  { value: "click", label: "누르면" },
  { value: "hover", label: "마우스를 올리면" },
];
const ACTIONS = (Object.keys(ACTION_LABEL) as InteractionAction["type"][]).map((value) => ({ value, label: ACTION_LABEL[value] }));
const NO_SLIDES: never[] = [];

/**
 * 인터랙션 창: 선택한 요소를 누르거나 마우스를 올렸을 때 할 일.
 * 슬라이드 쇼·내보낸 HTML 에서 동작하고, Tab 으로 초점을 옮겨 Enter·Space 로도 쓸 수 있다.
 */
function InteractionPane() {
  const slide = useCurrentSlide();
  const slides = useEditor((s) => s.doc?.slides ?? NO_SLIDES);
  const sel = useSelectedElements();
  const el = sel.length === 1 ? sel[0] : undefined;
  const list = el?.interactions ?? [];
  const others = slide?.elements.filter((e) => e.id !== el?.id) ?? [];
  const hover = (id: string | null) => useAnimRec.getState().setHover(id);

  const save = (next: Interaction[], hidden = !!el?.startHidden) => el && setInteractions(el, next, hidden);
  const patch = (i: number, p: Partial<Interaction>) => save(list.map((x, k) => (k === i ? { ...x, ...p } : x)));
  const setAction = (i: number, a: InteractionAction) => patch(i, { action: a });

  return (
    <div className="bg-pane int-pane">
      <fieldset className="bg-kinds">
        <legend>만들기</legend>
        <div className="bg-row">
          <button type="button" className="fmt-btn" onClick={() => void insertTabs()}>
            탭 넣기
          </button>
          <button type="button" className="fmt-btn" onClick={() => void insertQuiz()}>
            퀴즈 넣기
          </button>
        </div>
        <p className="bg-muted chart-hint">
          탭: 탭을 누르면 그 내용만 보입니다. 퀴즈: 정답·오답에 따라 다른 표시가 나옵니다. 글자와 위치는 바로 고칠 수 있습니다.
        </p>
      </fieldset>

      {!el && <p className="bg-muted chart-hint">요소를 하나 고르면 누르거나 마우스를 올렸을 때 할 일을 정할 수 있습니다.</p>}
      {el && (
        <fieldset className="bg-kinds">
          <legend>{elementLabel(el)}</legend>
          <label className="int-check">
            <input type="checkbox" checked={!!el.startHidden} onChange={(e) => void save(list, e.target.checked)} />
            처음에는 숨기기 (다른 요소의 동작으로 보이기)
          </label>
          {list.map((it, i) => {
            const a = it.action;
            return (
              <div key={i} className="int-card">
                <div className="int-row">
                  <RibbonSelect value={it.trigger} width={120} options={TRIGGERS} onChange={(v) => void patch(i, { trigger: v as InteractionTrigger })} />
                  <RibbonSelect
                    value={a.type}
                    width={150}
                    options={ACTIONS}
                    onChange={(v) => void setAction(i, defaultAction(v as InteractionAction["type"], slide, el.id))}
                  />
                  <button type="button" className="chart-x" title="빼기" onClick={() => void save(list.filter((_, k) => k !== i))}>
                    <Trash2 size={13} />
                  </button>
                </div>
                {(a.type === "show" || a.type === "hide" || a.type === "toggle") && (
                  <div className="int-targets">
                    {others.length === 0 && <span className="bg-muted">이 슬라이드에 다른 요소가 없습니다</span>}
                    {others.map((o) => (
                      <label key={o.id} onPointerEnter={() => hover(o.id)} onPointerLeave={() => hover(null)}>
                        <input
                          type="checkbox"
                          checked={a.targets.includes(o.id)}
                          onChange={(e) => void setAction(i, { ...a, targets: e.target.checked ? [...a.targets, o.id] : a.targets.filter((t) => t !== o.id) })}
                        />
                        {elementLabel(o)}
                        {o.startHidden ? " (숨김)" : ""}
                      </label>
                    ))}
                  </div>
                )}
                {a.type === "play" && (
                  <div className="int-row">
                    <RibbonSelect
                      value={a.target}
                      width={150}
                      options={[el, ...others].map((o) => ({ value: o.id, label: o.id === el.id ? "이 요소" : elementLabel(o) }))}
                      onChange={(v) => void setAction(i, { ...a, target: v })}
                    />
                    <RibbonSelect
                      value={a.preset}
                      width={120}
                      options={PRESETS.map((p) => ({ value: p.preset, label: p.label }))}
                      onChange={(v) => void setAction(i, { ...a, preset: v as AnimPreset })}
                    />
                  </div>
                )}
                {a.type === "goToSlide" && (
                  <RibbonSelect
                    value={a.slideId}
                    width={280}
                    options={slides.map((s, k) => ({
                      value: s.id,
                      label: `${k + 1}. ${s.elements.map(elementLabel)[0] ?? "슬라이드"}${s.hidden ? " (숨김: 갈 수 없음)" : ""}`,
                    }))}
                    onChange={(v) => void setAction(i, { ...a, slideId: v })}
                  />
                )}
                {a.type === "script" && (
                  <div className="int-script" style={{ display: "grid", gap: 4 }}>
                    <input
                      className="font-search"
                      defaultValue={a.name}
                      key={a.name}
                      placeholder="함수 이름 (예: openMenu)"
                      spellCheck={false}
                      aria-invalid={!isHandlerName(a.name)}
                      onBlur={(e) => {
                        const name = e.target.value.trim();
                        if (name !== a.name && isHandlerName(name)) void setAction(i, { ...a, name });
                        else e.target.value = a.name;
                      }}
                    />
                    <span className="bg-muted">
                      스크립트 창에서 <code>SlideFlow.on("{a.name}", (el, info) =&gt; {"{ … }"})</code> 로 등록합니다. 내보낸 웹에서만 실행됩니다.
                    </span>
                  </div>
                )}
                {a.type === "openLink" && (
                  <input
                    className="font-search"
                    defaultValue={a.url}
                    placeholder="https://…"
                    onBlur={(e) => {
                      const url = e.target.value.trim();
                      if (url !== a.url) void setAction(i, { ...a, url });
                    }}
                  />
                )}
              </div>
            );
          })}
          <button type="button" className="fmt-btn" onClick={() => void save([...list, { trigger: "click", action: defaultAction("toggle", slide, el.id) }])}>
            <Plus size={13} /> 동작 추가
          </button>
          <p className="bg-muted chart-hint">슬라이드 쇼와 내보낸 HTML 에서 동작합니다. 키보드로는 Tab 으로 고르고 Enter·Space 로 누릅니다.</p>
        </fieldset>
      )}
    </div>
  );
}

const pane: PaneDef = { id: "interaction", title: "인터랙션", Component: InteractionPane, width: 340, level: "advanced" };
export default pane;

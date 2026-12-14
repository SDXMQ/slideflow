import { useAnimRec } from "../../animation/record.ts";
import { KIND_LABEL, presetInfo, slideSequence, TRIGGERS, useAnimSel, type SeqItem } from "../../animation/sequence.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { CanvasLayerDef, CanvasLayerProps } from "../registry.ts";
import { animMenu } from "../../animation/menu.ts";
import { useCanvasMenu } from "../contextMenus.tsx";

const DEFAULT_WIDTH = 1920;
const triggerLabel = (t: string) => TRIGGERS.find((x) => x.value === t)?.label ?? t;

/**
 * 애니메이션 번호표: 애니메이션 탭이나 애니메이션 창을 열면 요소마다 왼쪽 위에
 * 재생 순서(클릭 번호)를 종류별 색으로 붙인다. 0 은 슬라이드에 들어올 때 자동 재생.
 * 번호를 누르면 그 요소와 애니메이션을 고르고, 마우스를 올리면 요소에 테두리가 생긴다.
 */
function AnimTagsLayer({ scale }: CanvasLayerProps) {
  const slide = useCurrentSlide();
  const width = useEditor((s) => s.doc?.meta.size.width ?? DEFAULT_WIDTH);
  const show = useEditor((s) => s.activeTab === "animations" || s.rightPane === "animation");
  const sel = useAnimSel((s) => s.sel);
  if (!slide || !show) return null;

  const byEl = new Map<string, SeqItem[]>();
  for (const it of slideSequence(slide)) {
    const arr = byEl.get(it.elementId) ?? [];
    arr.push(it);
    byEl.set(it.elementId, arr);
  }
  if (!byEl.size) return null;

  const k = 1 / scale;
  const choose = (it: SeqItem) => {
    useAnimSel.getState().setSel({ elementId: it.elementId, index: it.index });
    editor().setSelection([it.elementId]);
  };
  const hover = (id: string | null) => useAnimRec.getState().setHover(id);

  return (
    <div className="at-layer">
      {[...byEl.entries()].map(([id, items]) => {
        const f = items[0].element.frame;
        // 요소 바깥 왼쪽에 붙이고, 슬라이드 왼쪽 끝에 걸리면 요소 안쪽으로
        const outside = f.x * scale > 24 * items.length + 6;
        const pos = outside ? { right: width - f.x + 3 * k, transformOrigin: "100% 0" } : { left: Math.max(0, f.x) + 3 * k, transformOrigin: "0 0" };
        return (
          <div
            key={id}
            className="at-tags"
            style={{ ...pos, top: Math.max(0, f.y), transform: `scale(${k})` }}
            onPointerEnter={() => hover(id)}
            onPointerLeave={() => hover(null)}
          >
            {items.map((it) => {
              const info = presetInfo(it.anim.preset, it.anim);
              const trig = it.step < 0;
              const active = sel?.elementId === it.elementId && sel.index === it.index;
              return (
                <button
                  key={it.index}
                  type="button"
                  className={`at-tag is-${info.kind}${active ? " is-active" : ""}`}
                  title={`${trig ? "트리거" : it.step === 0 ? "자동" : `${it.step}번째 클릭`} · ${KIND_LABEL[info.kind]} ${info.label} · ${triggerLabel(it.anim.trigger)} (우클릭: 옵션)`}
                  onPointerDown={(e) => e.stopPropagation()}
                  onContextMenu={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    useCanvasMenu.getState().open({ x: e.clientX, y: e.clientY, items: animMenu(it) });
                  }}
                  onClick={(e) => {
                    e.stopPropagation();
                    choose(it);
                  }}
                >
                  {trig ? "⚡" : it.step === 0 ? "▶" : it.step}
                </button>
              );
            })}
          </div>
        );
      })}
    </div>
  );
}

const layer: CanvasLayerDef = { id: "anim-tags", order: 145, Component: AnimTagsLayer };
export default layer;

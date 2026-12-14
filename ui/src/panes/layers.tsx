import { useState } from "react";
import { ArrowDown, ArrowUp, Box, Frame, ChartColumn, Film, Image, Layers, Music, PenLine, Shapes, Sigma, Smile, Spline, Table, Type, Workflow, ZoomIn } from "lucide-react";
import { batch } from "../editor/actions.ts";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { Command, Element, Id } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 레이어 창: 현재 슬라이드의 개체를 쌓인 순서대로 (맨 위가 맨 앞) 보여 준다.
 * 누르면 선택 (Ctrl·Shift 로 여러 개), 끌어 놓거나 화살표 버튼으로 앞뒤 순서를 바꾼다.
 * 순서 바꾸기는 setZIndex 묶음 1회 = Undo 1단계. 이름·잠금·숨김은 모델에 필드가 생기면 더한다 (docs/ROADMAP.md F1).
 */

const KIND: Record<Element["content"]["type"], [string, typeof Type]> = {
  text: ["텍스트", Type],
  shape: ["도형", Shapes],
  path: ["자유형", Spline],
  image: ["그림", Image],
  ink: ["잉크", PenLine],
  icon: ["아이콘", Smile],
  video: ["비디오", Film],
  audio: ["오디오", Music],
  table: ["표", Table],
  chart: ["차트", ChartColumn],
  diagram: ["다이어그램", Workflow],
  equation: ["수식", Sigma],
  model3d: ["3D 모델", Box],
  frame: ["프레임", Frame],
  zoom: ["확대/축소", ZoomIn],
};

/** 목록에 보일 짧은 설명 (텍스트 첫 줄, 그림 대체 텍스트 등) */
export function layerLabel(el: Element): string {
  const c = el.content;
  const clip = (s: string) => (s.length > 28 ? s.slice(0, 28) + "…" : s);
  const comp = el.web?.component;
  if (comp?.type === "main") return `◆ ${clip(comp.name)}`;
  if (comp?.type === "instance") return `◇ 인스턴스`;
  if (c.type === "text") {
    const line = c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).find((t) => t.trim());
    return line ? clip(line.trim()) : "빈 텍스트";
  }
  if (c.type === "image" && c.alt.trim()) return clip(c.alt.trim());
  if (c.type === "chart" && c.title.trim()) return clip(c.title.trim());
  if (c.type === "icon") return c.name;
  return KIND[c.type][0];
}

/** 개체 id 를 목록의 to 위치(쌓인 순서, 0 = 맨 뒤)로 옮기는 명령 */
function moveTo(order: Id[], id: Id, to: number): Command | null {
  const from = order.indexOf(id);
  to = Math.max(0, Math.min(order.length - 1, to));
  if (from < 0 || from === to) return null;
  order.splice(from, 1);
  order.splice(to, 0, id);
  return { type: "setZIndex", elementId: id, index: to };
}

function LayersPane() {
  const slide = useCurrentSlide();
  const selection = useEditor((s) => s.selection);
  const setSelection = useEditor((s) => s.setSelection);
  const [dragId, setDragId] = useState<Id | null>(null);
  const [overIndex, setOverIndex] = useState<number | null>(null);
  if (!slide) return null;
  if (!slide.elements.length) return <div className="bg-pane bg-muted">이 슬라이드에는 개체가 없습니다.</div>;

  const order = slide.elements.map((e) => e.id);
  const top = [...slide.elements].reverse();
  const grouped = new Set((slide.groups ?? []).flat());
  const sel = new Set(selection);

  const pick = (id: Id, e: React.MouseEvent) => {
    if (e.ctrlKey || e.metaKey) setSelection(sel.has(id) ? selection.filter((x) => x !== id) : [...selection, id]);
    else if (e.shiftKey && selection.length) {
      const a = top.findIndex((x) => x.id === selection[selection.length - 1]);
      const b = top.findIndex((x) => x.id === id);
      const [lo, hi] = a < b ? [a, b] : [b, a];
      setSelection(top.slice(lo, hi + 1).map((x) => x.id));
    } else setSelection([id]);
  };
  const apply = (cmds: (Command | null)[]) => {
    const list = cmds.filter((c): c is Command => c !== null);
    if (list.length) void editor().apply(list.length === 1 ? list[0] : batch(list));
  };
  /** 목록 위치(맨 위 = 0)를 쌓인 순서로 */
  const zOf = (row: number) => order.length - 1 - row;

  return (
    <div className="bg-pane layers-pane">
      <ul className="layers-list" role="listbox" aria-label="개체 순서 (맨 위가 맨 앞)" aria-multiselectable="true">
        {top.map((el, row) => {
          const [kind, Icon] = KIND[el.content.type];
          const z = zOf(row);
          return (
            <li
              key={el.id}
              role="option"
              aria-selected={sel.has(el.id)}
              className={`layers-row${sel.has(el.id) ? " is-selected" : ""}${overIndex === row && dragId !== el.id ? " is-over" : ""}`}
              draggable
              onClick={(e) => pick(el.id, e)}
              onDragStart={(e) => {
                setDragId(el.id);
                e.dataTransfer.effectAllowed = "move";
                e.dataTransfer.setData("text/plain", el.id);
              }}
              onDragOver={(e) => {
                if (!dragId) return;
                e.preventDefault();
                setOverIndex(row);
              }}
              onDragLeave={() => setOverIndex((r) => (r === row ? null : r))}
              onDrop={(e) => {
                e.preventDefault();
                if (dragId) apply([moveTo([...order], dragId, z)]);
                setDragId(null);
                setOverIndex(null);
              }}
              onDragEnd={() => {
                setDragId(null);
                setOverIndex(null);
              }}
              title={`${kind} · ${el.id}`}
            >
              <Icon size={14} strokeWidth={1.75} aria-hidden />
              <span className="layers-name">{layerLabel(el)}</span>
              {grouped.has(el.id) && (
                <span className="layers-badge" title="그룹에 속함">
                  <Layers size={11} aria-hidden />
                </span>
              )}
              <button
                type="button"
                className="layers-btn"
                aria-label={`${layerLabel(el)} 앞으로`}
                disabled={z === order.length - 1}
                onClick={(e) => {
                  e.stopPropagation();
                  apply([moveTo([...order], el.id, z + 1)]);
                }}
              >
                <ArrowUp size={12} />
              </button>
              <button
                type="button"
                className="layers-btn"
                aria-label={`${layerLabel(el)} 뒤로`}
                disabled={z === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  apply([moveTo([...order], el.id, z - 1)]);
                }}
              >
                <ArrowDown size={12} />
              </button>
            </li>
          );
        })}
      </ul>
      <span className="bg-muted">맨 위가 맨 앞입니다. 끌어 놓아 순서를 바꿀 수 있습니다.</span>
    </div>
  );
}

const pane: PaneDef = { id: "layers", title: "레이어", Component: LayersPane, width: 260 };
export default pane;

import { useState } from "react";
import { ArrowDown, ArrowUp, Box, Camera, CodeXml, Eye, EyeOff, Frame, ChartColumn, Film, Image, Layers, Music, PenLine, Pencil, Shapes, Sigma, Smile, Spline, Table, Type, Workflow, ZoomIn } from "lucide-react";
import { batch } from "../editor/actions.ts";
import { clipLabel, customElementName } from "../editor/elementName.ts";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { Command, Element, Id } from "../model.ts";
import type { PaneDef } from "./registry.ts";

/**
 * 선택 창(레이어): 현재 슬라이드의 개체를 쌓인 순서대로 (맨 위가 맨 앞) 보여 준다.
 * 누르면 선택 (Ctrl·Shift 로 여러 개), 더블클릭이나 연필 단추로 이름 변경, 눈 아이콘으로 표시/숨김 전환,
 * 끌어 놓거나 화살표 단추로 앞뒤 순서를 바꾼다. 순서 바꾸기는 setZIndex 묶음 1회 = Undo 1단계.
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
  cameo: ["카메오", Camera],
  code: ["코드 블록", CodeXml],
};

/** 목록에 보일 이름 (사용자 지정 이름 우선, 없으면 텍스트 첫 줄·그림 대체 텍스트 등) */
export function layerLabel(el: Element): string {
  const named = customElementName(el);
  if (named) return named;
  const c = el.content;
  const comp = el.web?.component;
  if (comp?.type === "main") return `◆ ${clipLabel(comp.name)}`;
  if (comp?.type === "instance") return `◇ 인스턴스`;
  if (c.type === "text") {
    const line = c.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).find((t) => t.trim());
    return line ? clipLabel(line.trim()) : "빈 텍스트";
  }
  if (c.type === "image" && c.alt.trim()) return clipLabel(c.alt.trim());
  if (c.type === "chart" && c.title.trim()) return clipLabel(c.title.trim());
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
  const [editingId, setEditingId] = useState<Id | null>(null);
  const [draftName, setDraftName] = useState("");
  if (!slide) return null;
  if (!slide.elements.length) return <div className="bg-pane bg-muted">이 슬라이드에는 개체가 없습니다.</div>;

  const order = slide.elements.map((e) => e.id);
  const top = [...slide.elements].reverse();
  const grouped = new Set((slide.groups ?? []).flat());
  const sel = new Set(selection);
  const anyHidden = slide.elements.some((e) => e.hidden);
  const anyVisible = slide.elements.some((e) => !e.hidden);

  const pick = (id: Id, e: React.MouseEvent) => {
    if (editingId === id) return;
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
  const startRename = (el: Element) => {
    setEditingId(el.id);
    setDraftName(el.name ?? "");
  };
  const commitRename = (el: Element) => {
    const clean = draftName.trim();
    const prev = el.name?.trim() ?? "";
    setEditingId(null);
    if (clean === prev) return;
    void editor().apply({ type: "setElementName", elementId: el.id, name: clean || null });
  };
  const setHiddenAll = (hidden: boolean) => {
    const cmds = slide.elements
      .filter((e) => !!e.hidden !== hidden)
      .map((e): Command => ({ type: "setElementHidden", elementId: e.id, hidden }));
    if (cmds.length) {
      if (hidden && selection.length) setSelection([]);
      apply(cmds);
    }
  };
  const toggleHidden = (el: Element) => {
    const next = !el.hidden;
    if (next && sel.has(el.id)) setSelection(selection.filter((x) => x !== el.id));
    apply([{ type: "setElementHidden", elementId: el.id, hidden: next }]);
  };
  /** 목록 위치(맨 위 = 0)를 쌓인 순서로 */
  const zOf = (row: number) => order.length - 1 - row;

  return (
    <div className="bg-pane layers-pane">
      <div className="layers-bar">
        <button type="button" className="fmt-btn" disabled={!anyHidden} onClick={() => setHiddenAll(false)}>
          모두 표시
        </button>
        <button type="button" className="fmt-btn" disabled={!anyVisible} onClick={() => setHiddenAll(true)}>
          모두 숨기기
        </button>
      </div>
      <ul className="layers-list" role="listbox" aria-label="개체 순서 (맨 위가 맨 앞)" aria-multiselectable="true">
        {top.map((el, row) => {
          const [kind, Icon] = KIND[el.content.type];
          const z = zOf(row);
          const isEditing = editingId === el.id;
          const label = layerLabel(el);
          return (
            <li
              key={el.id}
              role="option"
              aria-selected={sel.has(el.id)}
              className={`layers-row${sel.has(el.id) ? " is-selected" : ""}${el.hidden ? " is-hidden" : ""}${overIndex === row && dragId !== el.id ? " is-over" : ""}`}
              draggable={!isEditing}
              onClick={(e) => pick(el.id, e)}
              onDragStart={(e) => {
                if (isEditing) {
                  e.preventDefault();
                  return;
                }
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
              {isEditing ? (
                <input
                  type="text"
                  className="layers-rename"
                  autoFocus
                  maxLength={120}
                  value={draftName}
                  placeholder={label}
                  onClick={(e) => e.stopPropagation()}
                  onChange={(e) => setDraftName(e.target.value)}
                  onBlur={() => commitRename(el)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Enter") {
                      e.preventDefault();
                      commitRename(el);
                    } else if (e.key === "Escape") {
                      e.preventDefault();
                      setEditingId(null);
                    }
                  }}
                />
              ) : (
                <span
                  className="layers-name"
                  onDoubleClick={(e) => {
                    e.stopPropagation();
                    startRename(el);
                  }}
                  title="더블클릭하여 개체 이름 변경"
                >
                  {label}
                </span>
              )}
              {grouped.has(el.id) && (
                <span className="layers-badge" title="그룹에 속함">
                  <Layers size={11} aria-hidden />
                </span>
              )}
              {!isEditing && (
                <button
                  type="button"
                  className="layers-btn"
                  aria-label={`${label} 이름 변경`}
                  title="이름 변경"
                  onClick={(e) => {
                    e.stopPropagation();
                    startRename(el);
                  }}
                >
                  <Pencil size={11} />
                </button>
              )}
              <button
                type="button"
                className="layers-btn"
                aria-label={`${label} 앞으로`}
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
                aria-label={`${label} 뒤로`}
                disabled={z === 0}
                onClick={(e) => {
                  e.stopPropagation();
                  apply([moveTo([...order], el.id, z - 1)]);
                }}
              >
                <ArrowDown size={12} />
              </button>
              <button
                type="button"
                className="layers-btn"
                aria-label={el.hidden ? `${label} 표시` : `${label} 숨기기`}
                aria-pressed={!!el.hidden}
                title={el.hidden ? "개체 표시" : "개체 숨기기"}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleHidden(el);
                }}
              >
                {el.hidden ? <EyeOff size={12} /> : <Eye size={12} />}
              </button>
            </li>
          );
        })}
      </ul>
      <span className="bg-muted">더블클릭해 이름을 바꾸고, 눈 아이콘으로 숨깁니다. 끌어 놓아 순서를 바꿉니다.</span>
    </div>
  );
}

const pane: PaneDef = { id: "layers", title: "선택 창", Component: LayersPane, width: 260 };
export default pane;

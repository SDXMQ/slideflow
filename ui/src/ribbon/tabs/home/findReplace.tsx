import { useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { batch } from "../../../editor/actions.ts";
import { editor } from "../../../editor/store.ts";
import { clone, type Command, type Element, type TextContent } from "../../../model.ts";
import { Popover, RibbonButton } from "../../components.tsx";

/**
 * 찾기 / 바꾸기. 텍스트 요소의 런 안에서 찾는다 (런 경계를 넘는 일치는 찾지 않음).
 * 바꾸기는 바뀐 요소마다 setTextContent, 한 번에 batch 로 커밋 (Undo 1단계).
 */

const escapeRe = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

function textOf(el: Element) {
  return el.content.type === "text" ? el.content.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n") : "";
}

function contentOf(el: Element): TextContent | null {
  if (el.content.type !== "text") return null;
  const { type: _t, ...rest } = el.content;
  return clone(rest);
}

export function FindReplace({ mode, icon }: { mode: "find" | "replace"; icon: LucideIcon }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [repl, setRepl] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [msg, setMsg] = useState("");
  const anchor = useRef<HTMLDivElement>(null);

  const matches = (s: string) => (matchCase ? s.includes(query) : s.toLowerCase().includes(query.toLowerCase()));
  const re = () => new RegExp(escapeRe(query), matchCase ? "g" : "gi");

  /** 현재 위치 다음의 일치 요소로 이동. 반환: 찾았는지 */
  const findNext = () => {
    const s = editor();
    const doc = s.doc;
    if (!doc || !query) return false;
    const flat = doc.slides.flatMap((sl) => sl.elements.map((el) => ({ slideId: sl.id, el })));
    const curSlide = doc.slides.findIndex((x) => x.id === s.currentSlideId);
    const curEl = s.selection[0];
    let start = flat.findIndex((f) => f.el.id === curEl);
    if (start < 0) start = flat.findIndex((f) => doc.slides.findIndex((x) => x.id === f.slideId) >= curSlide) - 1;
    for (let k = 1; k <= flat.length; k++) {
      const f = flat[(start + k + flat.length) % flat.length];
      if (f && matches(textOf(f.el))) {
        s.selectSlide(f.slideId);
        s.setSelection([f.el.id]);
        setMsg("");
        return true;
      }
    }
    setMsg("찾는 내용이 없습니다.");
    return false;
  };

  const replaceOne = async () => {
    const s = editor();
    const el = s.doc?.slides.find((x) => x.id === s.currentSlideId)?.elements.find((e) => e.id === s.selection[0]);
    const content = el && contentOf(el);
    if (el && content && matches(textOf(el))) {
      let done = false;
      for (const p of content.paragraphs)
        for (const r of p.runs)
          if (!done && re().test(r.text)) {
            r.text = r.text.replace(new RegExp(escapeRe(query), matchCase ? "" : "i"), repl);
            done = true;
          }
      if (done) await s.apply({ type: "setTextContent", elementId: el.id, content });
    }
    findNext();
  };

  const replaceAll = async () => {
    const doc = editor().doc;
    if (!doc || !query) return;
    let count = 0;
    const cmds: Command[] = [];
    for (const sl of doc.slides)
      for (const el of sl.elements) {
        const content = contentOf(el);
        if (!content) continue;
        let changed = false;
        for (const p of content.paragraphs)
          for (const r of p.runs) {
            const n = r.text.match(re())?.length ?? 0;
            if (n) {
              count += n;
              changed = true;
              r.text = r.text.replace(re(), repl);
            }
          }
        if (changed) cmds.push({ type: "setTextContent", elementId: el.id, content });
      }
    if (cmds.length) await editor().apply(batch(cmds));
    setMsg(count ? `${count}개 항목을 바꿨습니다.` : "찾는 내용이 없습니다.");
  };

  return (
    <div ref={anchor}>
      <RibbonButton icon={icon} label={mode === "find" ? "찾기" : "바꾸기"} onClick={() => setOpen((o) => !o)} />
      <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)}>
        <form
          className="find-box"
          onSubmit={(e) => {
            e.preventDefault();
            findNext();
          }}
          onKeyDown={(e) => e.stopPropagation()}
        >
          <label>
            찾을 내용
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          {mode === "replace" && (
            <label>
              바꿀 내용
              <input value={repl} onChange={(e) => setRepl(e.target.value)} />
            </label>
          )}
          <label className="find-check">
            <input type="checkbox" checked={matchCase} onChange={(e) => setMatchCase(e.target.checked)} /> 대/소문자 구분
          </label>
          <div className="find-actions">
            <button type="submit" disabled={!query}>
              다음 찾기
            </button>
            {mode === "replace" && (
              <>
                <button type="button" disabled={!query} onClick={replaceOne}>
                  바꾸기
                </button>
                <button type="button" disabled={!query} onClick={replaceAll}>
                  모두 바꾸기
                </button>
              </>
            )}
          </div>
          {msg && <div className="find-msg">{msg}</div>}
        </form>
      </Popover>
    </div>
  );
}

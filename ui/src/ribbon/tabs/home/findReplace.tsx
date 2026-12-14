import { useRef, useState } from "react";
import type { LucideIcon } from "lucide-react";
import { registerFont } from "../../../design/fonts.ts";
import { batch } from "../../../editor/actions.ts";
import { editor, useEditor } from "../../../editor/store.ts";
import { buildReplaceFontCommands, collectUsedFonts } from "../../../editor/textTools.ts";
import { clone, findSlide, type Command, type Element, type TextContent } from "../../../model.ts";
import { Popover, RibbonButton } from "../../components.tsx";
import { FontPicker } from "./fontPicker.tsx";

/**
 * 찾기 / 바꾸기 (텍스트 및 글꼴 일괄 바꾸기).
 * 텍스트 바꾸기는 런 안에서 찾으며, 글꼴 바꾸기는 사용 중인 글꼴과 테마 글꼴을 일괄 바꾼다.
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
  const [tab, setTab] = useState<"text" | "font">("text");
  const [query, setQuery] = useState("");
  const [repl, setRepl] = useState("");
  const [matchCase, setMatchCase] = useState(false);
  const [fromFont, setFromFont] = useState("");
  const [toFont, setToFont] = useState("Pretendard");
  const [msg, setMsg] = useState("");
  const anchor = useRef<HTMLDivElement>(null);
  const doc = useEditor((s) => s.doc);
  const usedFonts = open && mode === "replace" && tab === "font" ? collectUsedFonts(doc) : [];
  const selectedFrom = usedFonts.includes(fromFont) ? fromFont : (usedFonts[0] ?? "");

  const matches = (s: string) => (matchCase ? s.includes(query) : s.toLowerCase().includes(query.toLowerCase()));
  const re = () => new RegExp(escapeRe(query), matchCase ? "g" : "gi");

  /** 현재 위치 다음의 일치 요소로 이동. 반환: 찾았는지 */
  const findNext = () => {
    const s = editor();
    const curDoc = s.doc;
    if (!curDoc || !query) return false;
    const flat = curDoc.slides.flatMap((sl) => sl.elements.map((el) => ({ slideId: sl.id, el })));
    const curSlide = curDoc.slides.findIndex((x) => x.id === s.currentSlideId);
    const curEl = s.selection[0];
    let start = flat.findIndex((f) => f.el.id === curEl);
    if (start < 0) start = flat.findIndex((f) => curDoc.slides.findIndex((x) => x.id === f.slideId) >= curSlide) - 1;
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
    const el = findSlide(s.doc, s.currentSlideId)?.elements.find((e) => e.id === s.selection[0]);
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
    const curDoc = editor().doc;
    if (!curDoc || !query) return;
    let count = 0;
    const cmds: Command[] = [];
    for (const sl of curDoc.slides)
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

  const replaceFonts = async () => {
    if (!selectedFrom || !toFont.trim()) return;
    if (selectedFrom === toFont.trim()) {
      setMsg("현재 글꼴과 바꿀 글꼴이 같습니다.");
      return;
    }
    await registerFont(toFont.trim());
    const latestDoc = editor().doc;
    const { commands, runCount, themeChanged } = buildReplaceFontCommands(latestDoc, selectedFrom, toFont.trim());
    if (!commands.length) {
      setMsg("바꿀 글꼴이 적용된 텍스트가 없습니다.");
      return;
    }
    const ok = await editor().apply(batch(commands));
    if (ok) {
      setFromFont(toFont.trim());
      const parts = [runCount ? `${runCount}개 텍스트` : "", themeChanged ? "테마 글꼴" : ""].filter(Boolean).join(" 및 ");
      setMsg(`${parts || "글꼴"}을 '${toFont.trim()}'(으)로 바꿨습니다.`);
    }
  };

  return (
    <div ref={anchor}>
      <RibbonButton
        icon={icon}
        label={mode === "find" ? "찾기" : "바꾸기"}
        onClick={() => {
          setMsg("");
          setOpen((o) => !o);
        }}
      />
      <Popover anchor={anchor.current} open={open} onClose={() => setOpen(false)}>
        <div className="find-box" onKeyDown={(e) => e.stopPropagation()}>
          {mode === "replace" && (
            <div className="find-tabs" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={tab === "text"}
                className={tab === "text" ? "is-on" : ""}
                onClick={() => {
                  setTab("text");
                  setMsg("");
                }}
              >
                텍스트 바꾸기
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={tab === "font"}
                className={tab === "font" ? "is-on" : ""}
                onClick={() => {
                  setTab("font");
                  setMsg("");
                }}
              >
                글꼴 바꾸기
              </button>
            </div>
          )}

          {mode === "find" || tab === "text" ? (
            <form
              className="find-form"
              onSubmit={(e) => {
                e.preventDefault();
                findNext();
              }}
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
            </form>
          ) : (
            <div className="find-form">
              <label>
                바꿀 글꼴 (현재 문서 사용 목록)
                <select className="rb-select" value={selectedFrom} onChange={(e) => setFromFont(e.target.value)}>
                  {usedFonts.length ? (
                    usedFonts.map((f) => (
                      <option key={f} value={f}>
                        {f}
                      </option>
                    ))
                  ) : (
                    <option value="">사용 중인 글꼴 없음</option>
                  )}
                </select>
              </label>
              <label>
                새 글꼴
                <FontPicker width={264} value={toFont} onPick={setToFont} />
              </label>
              <div className="find-actions">
                <button type="button" className="is-primary" disabled={!selectedFrom || !toFont.trim()} onClick={() => void replaceFonts()}>
                  글꼴 바꾸기
                </button>
              </div>
            </div>
          )}
          {msg && <div className="find-msg">{msg}</div>}
        </div>
      </Popover>
    </div>
  );
}

import { TriangleAlert, X } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { docFonts, groupSystemFonts, importFontFiles, registerFont, setDocFonts, systemFonts, WEB_FONTS, type SystemFont } from "../design/fonts.ts";
import { ensureFontLinks } from "../design/themes.ts";
import { updateSelectedRuns } from "../editor/actions.ts";
import { editor, useEditor, useSelectedElements } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

const SAMPLE = "가나다 Abc 123";
const NO_FONTS: never[] = [];

/** 여러 파일 고르기 (취소하면 빈 배열) */
function pickFiles(accept: string): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = accept;
    input.multiple = true;
    input.addEventListener("change", () => resolve(Array.from(input.files ?? [])));
    input.addEventListener("cancel", () => resolve([]));
    input.click();
  });
}

/**
 * 글꼴 창: 문서 글꼴 목록, 무료 웹 글꼴 모음, PC 에 설치된 글꼴, 글꼴 파일(TTF/OTF) 가져오기.
 * 글꼴을 누르면 문서 글꼴에 올리고, 글자가 선택되어 있으면 그 글자에 바로 적용한다.
 */
function FontsPane() {
  const fonts = useEditor((s) => s.doc?.fonts ?? NO_FONTS);
  const hasText = useSelectedElements().some((e) => e.content.type === "text");
  const [tab, setTab] = useState<"web" | "pc">("web");
  const [query, setQuery] = useState("");
  const [pc, setPc] = useState<SystemFont[] | null>(null);
  const [note, setNote] = useState<string | null>(null);

  useEffect(() => ensureFontLinks(WEB_FONTS.map((w) => ({ family: w.family, cssUrl: w.cssUrl, fallback: [] }))), []);
  useEffect(() => {
    if (tab === "pc" && !pc) void systemFonts().then(setPc);
  }, [tab, pc]);

  const pcFamilies = useMemo(() => (pc ? groupSystemFonts(pc) : []), [pc]);
  const locked = useMemo(() => new Set(pcFamilies.filter((f) => !f.embeddable).map((f) => f.family)), [pcFamilies]);
  const q = query.trim().toLowerCase();
  const match = (...names: string[]) => !q || names.some((n) => n.toLowerCase().includes(q));

  const use = async (family: string) => {
    await registerFont(family);
    if (hasText) await updateSelectedRuns((r) => (r.font = family));
  };

  const importFiles = async () => {
    const files = await pickFiles(".ttf,.otf");
    if (!files.length) return;
    try {
      const r = await importFontFiles(files);
      setNote(
        r.locked.length
          ? `가져왔습니다. 다만 ${r.locked.join(", ")} 글꼴은 라이선스가 임베딩을 막아 내보낸 파일에는 들어가지 않습니다 (보는 PC 에 없으면 대체 글꼴로 보입니다).`
          : `가져왔습니다${r.added.length ? `: ${r.added.join(", ")}` : ""}. 내보낼 때 쓰인 글자만 작게 넣습니다.`,
      );
    } catch (e) {
      editor().setError(String(e));
    }
  };

  return (
    <div className="bg-pane fonts-pane">
      <fieldset className="bg-kinds">
        <legend>문서 글꼴</legend>
        {fonts.length === 0 && <p className="bg-muted chart-hint">테마 글꼴만 씁니다. 아래에서 글꼴을 고르면 여기에 올라갑니다.</p>}
        {fonts.map((f) => {
          const warn = f.source === "system" && locked.has(f.family);
          return (
            <div key={f.family} className="font-row">
              <button type="button" className="font-name" style={{ fontFamily: `'${f.family}'` }} onClick={() => void use(f.family)} title={hasText ? "선택한 글자에 적용" : f.family}>
                {f.family}
              </button>
              <span className="font-badge">{f.source === "web" ? "웹" : f.source === "file" ? "파일" : "PC"}</span>
              {warn && (
                <span title="라이선스가 임베딩을 막아 내보낸 파일에는 들어가지 않습니다">
                  <TriangleAlert size={14} className="font-warn" />
                </span>
              )}
              <button type="button" className="chart-x" title="문서 글꼴에서 빼기" onClick={() => void setDocFonts(docFonts().filter((x) => x.family !== f.family))}>
                <X size={12} />
              </button>
            </div>
          );
        })}
        <button type="button" className="fmt-btn" onClick={() => void importFiles()}>
          글꼴 파일 가져오기 (TTF·OTF)
        </button>
        {note && <p className="bg-muted chart-hint">{note}</p>}
        <p className="bg-muted chart-hint">웹 글꼴은 링크로, 가져온 글꼴과 PC 글꼴은 쓰인 글자만 내보낸 파일에 넣습니다.</p>
      </fieldset>

      <fieldset className="bg-kinds">
        <legend>글꼴 찾기</legend>
        <div className="bg-row">
          <button type="button" className={`fmt-btn${tab === "web" ? " is-on" : ""}`} onClick={() => setTab("web")}>
            무료 웹 글꼴
          </button>
          <button type="button" className={`fmt-btn${tab === "pc" ? " is-on" : ""}`} onClick={() => setTab("pc")}>
            PC 글꼴
          </button>
        </div>
        <input type="search" className="font-search" placeholder="이름으로 찾기" value={query} onChange={(e) => setQuery(e.target.value)} />
        <div className="font-list">
          {tab === "web" &&
            (["한글 고딕", "한글 명조", "한글 손글씨·장식", "영문"] as const).map((group) => {
              const items = WEB_FONTS.filter((w) => w.group === group && match(w.family, w.label));
              if (!items.length) return null;
              return (
                <div key={group}>
                  <div className="font-group">{group}</div>
                  {items.map((w) => (
                    <button key={w.family} type="button" className="font-item" onClick={() => void use(w.family)} title={hasText ? "선택한 글자에 적용" : "문서 글꼴에 추가"}>
                      <span className="font-label">{w.label}</span>
                      <span className="font-sample" style={{ fontFamily: `'${w.family}'` }}>
                        {SAMPLE}
                      </span>
                    </button>
                  ))}
                </div>
              );
            })}
          {tab === "pc" && !pc && <p className="bg-muted chart-hint">PC 글꼴을 읽는 중…</p>}
          {tab === "pc" &&
            pcFamilies
              .filter((f) => match(f.family, f.label))
              .slice(0, 300)
              .map((f) => (
                <button key={f.family} type="button" className="font-item" onClick={() => void use(f.family)} title={f.embeddable ? "문서 글꼴에 추가" : "라이선스가 임베딩을 막아 내보낸 파일에는 들어가지 않습니다"}>
                  <span className="font-label">
                    {f.label}
                    {!f.embeddable && <TriangleAlert size={12} className="font-warn" />}
                  </span>
                  <span className="font-sample" style={{ fontFamily: `'${f.family}'` }}>
                    {SAMPLE}
                  </span>
                </button>
              ))}
        </div>
      </fieldset>
    </div>
  );
}

const pane: PaneDef = { id: "fonts", title: "글꼴", Component: FontsPane, width: 320, level: "advanced" };
export default pane;

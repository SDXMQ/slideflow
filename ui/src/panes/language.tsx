import { useEffect, useState } from "react";
import { ArrowRight, Languages } from "lucide-react";
import { create } from "zustand";
import { updateSelectedText } from "../editor/actions.ts";
import { extractElementText, lookupHanja, lookupSynonyms, replaceWordInText, translateBasic } from "../editor/languageTools.ts";
import { editor, useSelectedElements } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

export type LanguageTab = "synonyms" | "hanja" | "translate";

const useLangUi = create<{ tab: LanguageTab; setTab: (tab: LanguageTab) => void }>()((set) => ({
  tab: "synonyms",
  setTab: (tab) => set({ tab }),
}));

/** 언어 도구 작업 창을 지정한 탭으로 연다 */
export function openLanguagePane(tab: LanguageTab) {
  useLangUi.getState().setTab(tab);
  if (editor().rightPane !== "language") editor().toggleRightPane("language");
}

function LanguagePane() {
  const tab = useLangUi((s) => s.tab);
  const setTab = useLangUi((s) => s.setTab);
  const sel = useSelectedElements();
  const singleText = sel.length === 1 && sel[0].content.type === "text" ? sel[0] : undefined;
  const sourceText = extractElementText(singleText);

  const [query, setQuery] = useState("");
  const [translateDir, setTranslateDir] = useState<"ko-en" | "en-ko">("ko-en");
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  useEffect(() => {
    if (sourceText.trim()) setQuery(sourceText.trim());
    setStatusMsg(null);
  }, [singleText?.id, sourceText]);

  const applyReplace = async (target: string, wordToReplace?: string) => {
    if (!singleText) return;
    const from = wordToReplace ?? query.trim();
    if (!from) return;
    let count = 0;
    await updateSelectedText((t) => {
      const res = replaceWordInText(t, from, target);
      count = res.replaced;
      t.paragraphs = res.content.paragraphs;
    });
    setStatusMsg(count > 0 ? `${count}곳을 '${target}'(으)로 바꿨습니다.` : `선택 텍스트에 '${from}'이(가) 없습니다.`);
  };

  const applyFullTranslate = async (translated: string) => {
    if (!singleText) return;
    await updateSelectedText((t) => {
      const firstRun = t.paragraphs[0]?.runs[0];
      const lines = translated.split("\n");
      t.paragraphs = lines.map((line, i) => ({
        ...(t.paragraphs[i] ?? { align: "left" }),
        runs: [{ ...(t.paragraphs[i]?.runs[0] ?? firstRun ?? {}), text: line }],
      }));
    });
    setStatusMsg("선택한 텍스트에 번역을 적용했습니다.");
  };

  const wordToken = query.trim().split(/\s+/)[0] ?? "";
  const synonyms = tab === "synonyms" ? lookupSynonyms(wordToken) : [];
  const hanjas = tab === "hanja" ? lookupHanja(wordToken) : [];
  const tr = tab === "translate" ? translateBasic(query, translateDir) : { text: "", matched: 0 };

  return (
    <div className="bg-pane lang-pane">
      <div className="fmt-tabs">
        <button type="button" className={`fmt-tab${tab === "synonyms" ? " active" : ""}`} onClick={() => setTab("synonyms")}>
          동의어
        </button>
        <button type="button" className={`fmt-tab${tab === "hanja" ? " active" : ""}`} onClick={() => setTab("hanja")}>
          한글/한자
        </button>
        <button type="button" className={`fmt-tab${tab === "translate" ? " active" : ""}`} onClick={() => setTab("translate")}>
          번역
        </button>
      </div>

      <label className="lang-field">
        <span>{tab === "translate" ? "원문" : "찾을 단어"}</span>
        <textarea
          className="memo-input"
          rows={tab === "translate" ? 3 : 2}
          value={query}
          placeholder={tab === "translate" ? "번역할 문장 또는 단어 입력" : "예: 목표, 혁신, 분석"}
          onChange={(e) => {
            setQuery(e.target.value);
            setStatusMsg(null);
          }}
        />
      </label>

      {tab === "synonyms" && (
        <div className="lang-section">
          <div className="lang-subhead">유사한 표현 ({synonyms.length})</div>
          {synonyms.length === 0 ? (
            <div className="bg-muted">'{wordToken || "단어"}'에 대한 유의어를 찾지 못했습니다.</div>
          ) : (
            <div className="lang-chips">
              {synonyms.map((s) => (
                <button
                  key={s}
                  type="button"
                  className="lang-chip"
                  disabled={!singleText}
                  title={singleText ? `'${wordToken}' → '${s}' 로 바꾸기` : "텍스트 상자를 선택하면 바로 바꿀 수 있습니다"}
                  onClick={() => void applyReplace(s, wordToken)}
                >
                  {s}
                </button>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === "hanja" && (
        <div className="lang-section">
          <div className="lang-subhead">한자 후보 ({hanjas.length})</div>
          {hanjas.length === 0 ? (
            <div className="bg-muted">'{wordToken || "단어"}'에 대한 한자 후보를 찾지 못했습니다.</div>
          ) : (
            <ul className="lang-hanja-list">
              {hanjas.map((h) => (
                <li key={h.hanja}>
                  <button
                    type="button"
                    className="lang-hanja-item"
                    disabled={!singleText}
                    title={singleText ? `'${wordToken}' → '${h.hanja}' 로 바꾸기` : "텍스트 상자를 선택하면 바로 바꿀 수 있습니다"}
                    onClick={() => void applyReplace(h.hanja, wordToken)}
                  >
                    <b>{h.hanja}</b>
                    <small>{h.meaning}</small>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {tab === "translate" && (
        <div className="lang-section">
          <div className="lang-dir">
            <button
              type="button"
              className={`fmt-btn${translateDir === "ko-en" ? " is-active" : ""}`}
              onClick={() => setTranslateDir("ko-en")}
            >
              한국어 <ArrowRight size={12} /> 영어
            </button>
            <button
              type="button"
              className={`fmt-btn${translateDir === "en-ko" ? " is-active" : ""}`}
              onClick={() => setTranslateDir("en-ko")}
            >
              영어 <ArrowRight size={12} /> 한국어
            </button>
          </div>
          <div className="lang-tr-box">
            <div className="lang-subhead">
              <Languages size={13} /> 번역 결과 (일치 {tr.matched}건)
            </div>
            <div className="lang-tr-result">{tr.text || "입력된 내용이 없습니다."}</div>
          </div>
          <button
            type="button"
            className="memo-btn is-primary"
            disabled={!singleText || !tr.text.trim()}
            onClick={() => void applyFullTranslate(tr.text)}
          >
            선택한 텍스트에 적용
          </button>
        </div>
      )}

      {statusMsg && <p className="bg-muted">{statusMsg}</p>}
      {!singleText && <p className="bg-muted">텍스트 상자 하나를 선택하면 클릭으로 바로 바꿀 수 있습니다.</p>}
    </div>
  );
}

const pane: PaneDef = { id: "language", title: "언어 도구", width: 300, Component: LanguagePane };
export default pane;

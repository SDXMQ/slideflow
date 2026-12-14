import { useEffect, useState } from "react";
import { ChevronLeft, ChevronRight, LayoutGrid } from "lucide-react";
import { create } from "zustand";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import { SlideThumb } from "./SlideThumb.tsx";

const PREFS_KEY = "slideflow.handoutPrefs";

export interface HandoutPrefs {
  perPage: 2 | 3 | 4 | 6 | 9;
  orientation: "portrait" | "landscape";
  showHeader: boolean;
  headerText: string;
  showFooter: boolean;
  footerText: string;
  showDate: boolean;
  showPageNumber: boolean;
  noteFontSize: number;
  showNotesHeader: boolean;
  notesHeader: string;
  showNotesFooter: boolean;
  notesFooter: string;
}

const DEFAULT_PREFS: HandoutPrefs = {
  perPage: 4,
  orientation: "portrait",
  showHeader: true,
  headerText: "",
  showFooter: true,
  footerText: "",
  showDate: true,
  showPageNumber: true,
  noteFontSize: 15,
  showNotesHeader: true,
  notesHeader: "",
  showNotesFooter: true,
  notesFooter: "",
};

function loadPrefs(): HandoutPrefs {
  try {
    const raw = localStorage.getItem(PREFS_KEY);
    if (!raw) return DEFAULT_PREFS;
    return { ...DEFAULT_PREFS, ...(JSON.parse(raw) as Partial<HandoutPrefs>) };
  } catch {
    return DEFAULT_PREFS;
  }
}

export const useHandoutPrefs = create<HandoutPrefs & { patch: (p: Partial<HandoutPrefs>) => void }>()((set) => ({
  ...loadPrefs(),
  patch: (p) =>
    set((s) => {
      const next = { ...s, ...p };
      const { patch: _fn, ...save } = next;
      try {
        localStorage.setItem(PREFS_KEY, JSON.stringify(save));
      } catch {
        /* localStorage 무시 */
      }
      return next;
    }),
}));

/** 노트 페이지 보기: 위쪽에 슬라이드 미리보기, 아래쪽에 발표자 노트를 큰 종이 레이아웃으로 편집 */
export function NotesPageView() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const html = useEditor((s) => s.slideHtml);
  const prefs = useHandoutPrefs();
  const [draft, setDraft] = useState(slide?.notes ?? "");

  useEffect(() => {
    setDraft(slide?.notes ?? "");
  }, [slide?.id, slide?.notes]);

  if (!doc || !slide) return null;
  const idx = doc.slides.findIndex((s) => s.id === slide.id);
  const { width, height } = doc.meta.size;

  const commit = () => {
    if (draft !== slide.notes) {
      void editor().apply({ type: "setSlideNotes", slideId: slide.id, notes: draft });
    }
  };
  const step = (d: number) => {
    commit();
    const n = doc.slides[idx + d];
    if (n) editor().selectSlide(n.id);
  };

  return (
    <div className="nh-view">
      <div className="nh-toolbar">
        <button type="button" className="fmt-btn" disabled={idx <= 0} onClick={() => step(-1)}>
          <ChevronLeft size={14} /> 이전 슬라이드
        </button>
        <span className="nh-page-ind">
          슬라이드 {idx + 1} / {doc.slides.length}
        </span>
        <button type="button" className="fmt-btn" disabled={idx >= doc.slides.length - 1} onClick={() => step(1)}>
          다음 슬라이드 <ChevronRight size={14} />
        </button>
        <span className="nh-spacer" />
        <button type="button" className="fmt-btn" onClick={() => editor().setView("normal")}>
          기본 보기로 돌아가기
        </button>
      </div>
      <div className="nh-sheet is-portrait">
        {prefs.showNotesHeader && (
          <div className="nh-sheet-hf is-top">
            <span>{prefs.notesHeader || doc.meta.title}</span>
            <span>{new Date().toLocaleDateString("ko-KR")}</span>
          </div>
        )}
        <div className="nh-notes-slide-box">
          <SlideThumb html={html[slide.id] ?? ""} width={440} stageW={width} stageH={height} />
        </div>
        <textarea
          className="nh-notes-area"
          style={{ fontSize: prefs.noteFontSize }}
          value={draft}
          placeholder="이 슬라이드의 발표자 노트를 입력하세요…"
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commit}
        />
        {prefs.showNotesFooter && (
          <div className="nh-sheet-hf is-bottom">
            <span>{prefs.notesFooter}</span>
            <span>{idx + 1}</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** 노트 마스터 보기: 노트 인쇄 페이지의 머리글·바닥글·노트 글자 크기를 설정하고 미리 보기 */
export function NotesMasterView() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide() ?? doc?.slides[0];
  const html = useEditor((s) => s.slideHtml);
  const prefs = useHandoutPrefs();
  if (!doc) return null;
  const { width, height } = doc.meta.size;

  return (
    <div className="nh-view">
      <div className="nh-toolbar">
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showNotesHeader} onChange={(e) => prefs.patch({ showNotesHeader: e.target.checked })} />
          머리글
          <input
            type="text"
            value={prefs.notesHeader}
            placeholder={doc.meta.title}
            disabled={!prefs.showNotesHeader}
            onChange={(e) => prefs.patch({ notesHeader: e.target.value })}
          />
        </label>
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showNotesFooter} onChange={(e) => prefs.patch({ showNotesFooter: e.target.checked })} />
          바닥글
          <input
            type="text"
            value={prefs.notesFooter}
            placeholder="바닥글 문구"
            disabled={!prefs.showNotesFooter}
            onChange={(e) => prefs.patch({ notesFooter: e.target.value })}
          />
        </label>
        <label className="nh-field">
          노트 글꼴 크기
          <input
            type="number"
            min={10}
            max={28}
            value={prefs.noteFontSize}
            onChange={(e) => prefs.patch({ noteFontSize: Math.max(10, Math.min(28, Number(e.target.value) || 15)) })}
          />
        </label>
        <span className="nh-spacer" />
        <button type="button" className="fmt-btn" onClick={() => editor().setView("normal")}>
          마스터 보기 닫기
        </button>
      </div>
      <div className="nh-sheet is-portrait">
        {prefs.showNotesHeader && (
          <div className="nh-sheet-hf is-top">
            <span>{prefs.notesHeader || doc.meta.title}</span>
            <span>{new Date().toLocaleDateString("ko-KR")}</span>
          </div>
        )}
        <div className="nh-notes-slide-box">
          {slide && <SlideThumb html={html[slide.id] ?? ""} width={420} stageW={width} stageH={height} />}
        </div>
        <div className="nh-notes-preview" style={{ fontSize: prefs.noteFontSize }}>
          {slide?.notes?.trim() || "여기에 발표자 노트가 표시됩니다. 노트 페이지 보기나 아래 노트 창에서 슬라이드별 노트를 작성할 수 있습니다."}
        </div>
        {prefs.showNotesFooter && (
          <div className="nh-sheet-hf is-bottom">
            <span>{prefs.notesFooter || "노트 바닥글"}</span>
            <span>1</span>
          </div>
        )}
      </div>
    </div>
  );
}

/** 유인물 마스터 보기: 쪽당 슬라이드 수, 용지 방향, 머리글·바닥글·날짜·쪽 번호 편집 */
export function HandoutMasterView() {
  const doc = useEditor((s) => s.doc);
  const html = useEditor((s) => s.slideHtml);
  const prefs = useHandoutPrefs();
  if (!doc) return null;
  const { width, height } = doc.meta.size;

  const cols = prefs.perPage <= 3 ? 1 : prefs.perPage <= 6 ? 2 : 3;
  const shown = doc.slides.slice(0, prefs.perPage);
  const thumbW = prefs.orientation === "landscape" ? Math.round(620 / cols) : Math.round(440 / cols);

  return (
    <div className="nh-view">
      <div className="nh-toolbar">
        <label className="nh-field">
          <LayoutGrid size={14} /> 쪽당 슬라이드
          <select
            value={prefs.perPage}
            onChange={(e) => prefs.patch({ perPage: Number(e.target.value) as HandoutPrefs["perPage"] })}
          >
            {[2, 3, 4, 6, 9].map((n) => (
              <option key={n} value={n}>
                {n}장
              </option>
            ))}
          </select>
        </label>
        <label className="nh-field">
          방향
          <select
            value={prefs.orientation}
            onChange={(e) => prefs.patch({ orientation: e.target.value as HandoutPrefs["orientation"] })}
          >
            <option value="portrait">세로</option>
            <option value="landscape">가로</option>
          </select>
        </label>
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showHeader} onChange={(e) => prefs.patch({ showHeader: e.target.checked })} />
          머리글
          <input
            type="text"
            value={prefs.headerText}
            placeholder={doc.meta.title}
            disabled={!prefs.showHeader}
            onChange={(e) => prefs.patch({ headerText: e.target.value })}
          />
        </label>
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showFooter} onChange={(e) => prefs.patch({ showFooter: e.target.checked })} />
          바닥글
          <input
            type="text"
            value={prefs.footerText}
            placeholder="바닥글"
            disabled={!prefs.showFooter}
            onChange={(e) => prefs.patch({ footerText: e.target.value })}
          />
        </label>
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showDate} onChange={(e) => prefs.patch({ showDate: e.target.checked })} />
          날짜
        </label>
        <label className="nh-field">
          <input type="checkbox" checked={prefs.showPageNumber} onChange={(e) => prefs.patch({ showPageNumber: e.target.checked })} />
          쪽 번호
        </label>
        <span className="nh-spacer" />
        <button type="button" className="fmt-btn" onClick={() => editor().setView("normal")}>
          마스터 보기 닫기
        </button>
      </div>

      <div className={`nh-sheet ${prefs.orientation === "landscape" ? "is-landscape" : "is-portrait"}`}>
        {(prefs.showHeader || prefs.showDate) && (
          <div className="nh-sheet-hf is-top">
            <span>{prefs.showHeader ? (prefs.headerText || doc.meta.title) : ""}</span>
            <span>{prefs.showDate ? new Date().toLocaleDateString("ko-KR") : ""}</span>
          </div>
        )}
        <div className="nh-handout-grid" style={{ gridTemplateColumns: `repeat(${cols}, auto)` }}>
          {Array.from({ length: prefs.perPage }).map((_, i) => {
            const s = shown[i];
            return (
              <div key={i} className="nh-handout-slot">
                {s ? (
                  <SlideThumb html={html[s.id] ?? ""} width={thumbW} stageW={width} stageH={height} />
                ) : (
                  <div className="nh-handout-blank" style={{ width: thumbW, height: Math.round((thumbW * height) / width) }}>
                    {i + 1}
                  </div>
                )}
              </div>
            );
          })}
        </div>
        {(prefs.showFooter || prefs.showPageNumber) && (
          <div className="nh-sheet-hf is-bottom">
            <span>{prefs.showFooter ? prefs.footerText : ""}</span>
            <span>{prefs.showPageNumber ? "1" : ""}</span>
          </div>
        )}
      </div>
    </div>
  );
}

import { useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookText,
  FileArchive,
  FileCode,
  FilePlus,
  FolderOpen,
  FolderSearch,
  FolderX,
  House,
  Info,
  Printer,
  Save,
  SaveAll,
  Settings,
  type LucideIcon,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { buildHandoutHtml, type HandoutLayoutKind } from "../../editor/docTools.ts";
import { closeDocument, exportHtml, exportSite, openDocument, saveDocument, saveDocumentAs, settle } from "../../editor/file.ts";
import { loadAskMode, saveAskMode } from "../../editor/mode.ts";
import { editor, useEditor } from "../../editor/store.ts";
import { hasBackend } from "../../ipc.ts";
import { setBackstagePage, setShowStartScreen, showStartScreen, useBackstage } from "../../shell/backstage.ts";
import { BackstageInfo } from "../../shell/BackstageInfo.tsx";
import { PrintPage, RasterExportCards } from "../../shell/BackstageOutput.tsx";
import { RecentPanel, TemplateRow } from "../../shell/StartHome.tsx";
import type { RibbonTabDef } from "../registry.ts";

/**
 * 파일 (백스테이지) = 시작 화면.
 * 홈(새로 만들기 서식 + 최근 항목) / 새로 만들기 / 열기 / 정보 / 저장 / 다른 이름으로 저장 / 인쇄 / 내보내기 / 닫기 / 옵션
 */
function FileTab({ onClose }: { onClose: () => void }) {
  const page = useBackstage((s) => s.page);
  const setPage = setBackstagePage;
  const mode = useEditor((s) => s.mode);
  const [startScreen, setStartScreen] = useState(showStartScreen);
  const [askMode, setAskMode] = useState(loadAskMode);
  const [exported, setExported] = useState<string | null>(null);
  const [siteExported, setSiteExported] = useState<string | null>(null);
  const [handoutLayout, setHandoutLayout] = useState<HandoutLayoutKind>("notesRight");
  const [handoutExported, setHandoutExported] = useState<string | null>(null);
  const [quality, setQuality] = useState("85");
  const doc = useEditor((s) => s.doc);

  const run = (fn: () => Promise<unknown>) => async () => {
    const ok = await fn();
    if (ok !== false && ok !== null) onClose();
  };

  const item = (icon: LucideIcon, label: string, onClick: () => void, active = false) => (
    <button type="button" className={`bs-item${active ? " is-active" : ""}`} onClick={onClick}>
      {(() => {
        const I = icon;
        return <I size={18} strokeWidth={1.6} />;
      })()}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="backstage-body">
      <nav className="bs-nav">
        <button type="button" className="bs-back" title="돌아가기 (Esc)" onClick={onClose}>
          <ArrowLeft size={20} />
        </button>
        {item(House, "홈", () => setPage("home"), page === "home")}
        {item(FilePlus, "새로 만들기", () => setPage("new"), page === "new")}
        {item(FolderOpen, "열기", () => setPage("open"), page === "open")}
        <div className="bs-sep" />
        {item(Info, "정보", () => setPage("info"), page === "info")}
        {item(Save, "저장", run(saveDocument))}
        {item(SaveAll, "다른 이름으로 저장", run(saveDocumentAs))}
        {item(Printer, "인쇄", () => setPage("print"), page === "print")}
        {item(FileCode, "내보내기", () => setPage("export"), page === "export")}
        {item(FolderX, "닫기", async () => {
          if (await closeDocument()) setPage("home");
        })}
        <span className="bs-spacer" />
        {item(Settings, "옵션", () => setPage("options"), page === "options")}
      </nav>
      <section className="bs-content" onKeyDown={(e) => e.key === "Escape" && onClose()}>
        {page === "home" && (
          <>
            <div className="sh-section-head">
              <h1>새로 만들기</h1>
              <button type="button" className="sh-more" onClick={() => setPage("new")}>
                서식 더 보기 <ArrowRight size={16} />
              </button>
            </div>
            <TemplateRow limit={7} onDone={onClose} />
            <RecentPanel onDone={onClose} />
          </>
        )}
        {page === "new" && (
          <>
            <h1>새로 만들기</h1>
            <TemplateRow onDone={onClose} />
          </>
        )}
        {page === "open" && (
          <>
            <h1>열기</h1>
            <button type="button" className="sh-browse" onClick={run(openDocument)}>
              <FolderSearch size={28} strokeWidth={1.4} />
              <span>
                <b>찾아보기</b>
                <small>이 PC에서 .sflow 또는 SlideFlow로 내보낸 .html 파일 열기</small>
              </span>
            </button>
            <RecentPanel onDone={onClose} />
          </>
        )}
        {page === "options" && (
          <>
            <h1>옵션</h1>
            <div className="bs-card sh-options">
              <div>
                <h2>편집 화면</h2>
                <label className="bs-field">
                  기본 모드
                  <select value={mode} onChange={(e) => editor().setMode(e.target.value as typeof mode)}>
                    <option value="presentation">프레젠테이션 모드 (슬라이드 제작·발표)</option>
                    <option value="frontend">프론트엔드 모드 (슬라이드 + 코드 단위 웹 개발)</option>
                  </select>
                </label>
                <label className="sh-check">
                  <input
                    type="checkbox"
                    checked={askMode}
                    onChange={(e) => {
                      saveAskMode(e.target.checked);
                      setAskMode(e.target.checked);
                    }}
                  />
                  새 프레젠테이션을 만들 때 모드 묻기
                </label>
                <h2>시작</h2>
                <label className="sh-check">
                  <input
                    type="checkbox"
                    checked={startScreen}
                    onChange={(e) => {
                      setShowStartScreen(e.target.checked);
                      setStartScreen(e.target.checked);
                    }}
                  />
                  앱을 켤 때 시작 화면 보기
                </label>
              </div>
            </div>
          </>
        )}
        {page === "info" && <BackstageInfo onClose={onClose} />}
        {page === "print" && <PrintPage />}
        {page === "export" && (
          <>
            <h1>내보내기</h1>
            <RasterExportCards />
            <div className="bs-card">
              <FileCode size={32} strokeWidth={1.4} />
              <div>
                <h2>단일 HTML 파일</h2>
                <p>브라우저에서 바로 발표할 수 있는 파일 하나로 내보냅니다. 이미지·런타임이 포함되고, 나중에 SlideFlow에서 다시 열어 편집할 수 있습니다.</p>
                <label className="bs-field">
                  이미지
                  <select value={quality} onChange={(e) => setQuality(e.target.value)}>
                    <option value="85">최적화 (WebP, 표시 크기 2배까지 축소)</option>
                    <option value="95">고화질 (WebP 95)</option>
                    <option value="original">원본 그대로</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="bs-primary"
                  onClick={async () => {
                    const p = await exportHtml(quality === "original" ? null : Number(quality));
                    if (p) setExported(p);
                  }}
                >
                  HTML로 내보내기
                </button>
                {exported && <p className="bs-note">내보냄: {exported}</p>}
              </div>
            </div>
            <div className="bs-card">
              <FileArchive size={32} strokeWidth={1.4} />
              <div>
                <h2>웹사이트 (.zip)</h2>
                <p>
                  index.html, CSS, JS, 에셋 파일을 나눠 담은 zip 으로 내보냅니다. 개체의 위치와 서식은 css/style.css 의 규칙으로 들어가서 코드를 직접 고치거나 GitHub Pages 같은 정적 호스팅에 그대로 올릴 수 있습니다.
                </p>
                <button
                  type="button"
                  className="bs-primary"
                  onClick={async () => {
                    const p = await exportSite();
                    if (p) setSiteExported(p);
                  }}
                >
                  zip으로 내보내기
                </button>
                {siteExported && <p className="bs-note">내보냄: {siteExported}</p>}
              </div>
            </div>
            <div className="bs-card">
              <BookText size={32} strokeWidth={1.4} />
              <div>
                <h2>유인물 만들기</h2>
                <p>슬라이드 축소판과 발표자 노트 또는 빈 메모 줄을 문서 형식으로 내보내 인쇄·배포할 수 있습니다.</p>
                <label className="bs-field">
                  배치
                  <select value={handoutLayout} onChange={(e) => setHandoutLayout(e.target.value as HandoutLayoutKind)}>
                    <option value="notesRight">슬라이드 옆에 노트</option>
                    <option value="notesBelow">슬라이드 아래에 노트</option>
                    <option value="linesRight">슬라이드 옆에 빈 줄</option>
                  </select>
                </label>
                <button
                  type="button"
                  className="bs-primary"
                  disabled={!doc || !hasBackend}
                  onClick={async () => {
                    if (!doc) return;
                    await settle();
                    const st = editor();
                    if (!st.doc) return;
                    const html = buildHandoutHtml(st.doc, st.slideHtml, st.runtimeCss, { layout: handoutLayout });
                    try {
                      const saved = await invoke<string | null>("export_handout_dialog", { html });
                      if (saved) setHandoutExported(saved);
                    } catch (e) {
                      st.setError(String(e));
                    }
                  }}
                >
                  유인물로 내보내기
                </button>
                {handoutExported && <p className="bs-note">내보냄: {handoutExported}</p>}
              </div>
            </div>
          </>
        )}
      </section>
    </div>
  );
}

const tab: RibbonTabDef = { id: "file", label: "파일", order: 0, backstage: true, Component: FileTab as RibbonTabDef["Component"] };
export default tab;

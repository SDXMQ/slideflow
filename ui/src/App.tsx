import { useEffect } from "react";
import { X } from "lucide-react";
import { Canvas } from "./canvas/Canvas.tsx";
import { loadFileInfo } from "./editor/file.ts";
import { startSession } from "./editor/session.ts";
import { useGlobalShortcuts } from "./editor/shortcuts.ts";
import { editor, useEditor } from "./editor/store.ts";
import { api, hasBackend } from "./ipc.ts";
import { NotesPane } from "./shell/NotesPane.tsx";
import { Ribbon } from "./shell/Ribbon.tsx";
import { SlidePanel } from "./shell/SlidePanel.tsx";
import { MasterPanel } from "./shell/MasterPanel.tsx";
import { ModePickDialog } from "./shell/ModePickDialog.tsx";
import { StatusBar } from "./shell/StatusBar.tsx";
import { TitleBar } from "./shell/TitleBar.tsx";
import { ReadingView, RightPaneHost, SorterView } from "./shell/Views.tsx";
import { OutlinePanel } from "./shell/OutlinePanel.tsx";
import { useOutline } from "./editor/outline.ts";
import { SlideShow } from "./slideshow/SlideShow.tsx";

/**
 * 편집기 레이아웃:
 *   제목 줄(빠른 실행) / 탭 바 / 리본
 *   썸네일 | 캔버스 + 노트 | 작업 창
 *   상태 표시줄
 */
export function App() {
  const view = useEditor((s) => s.view);
  const outline = useOutline((s) => s.open);
  const showNotes = useEditor((s) => s.showNotes);
  const error = useEditor((s) => s.error);
  const title = useEditor((s) => s.doc?.meta.title);

  useGlobalShortcuts();

  useEffect(() => {
    if (!hasBackend) return;
    api
      .runtimeCss()
      .then((runtimeCss) => useEditor.setState({ runtimeCss }))
      .catch((e) => editor().setError(String(e)));
    editor().refresh();
    loadFileInfo().catch(() => {});
    return startSession();
  }, []);

  useEffect(() => {
    document.title = title ? `${title} - SlideFlow` : "SlideFlow";
  }, [title]);

  return (
    <div className="app">
      <TitleBar />
      <Ribbon />
      <div className="main">
        {view === "normal" && (outline ? <OutlinePanel /> : <SlidePanel />)}
        {view === "master" && <MasterPanel />}
        <section className="center">
          {(view === "normal" || view === "master") && (
            <>
              <Canvas />
              {showNotes && view === "normal" && <NotesPane />}
            </>
          )}
          {view === "sorter" && <SorterView />}
          {view === "reading" && <ReadingView />}
        </section>
        {(view === "normal" || view === "master") && <RightPaneHost />}
      </div>
      <StatusBar />
      {error && (
        <div className="error-bar" role="alert">
          <span>{error}</span>
          <button type="button" className="icon-btn" onClick={() => editor().setError(null)} title="닫기">
            <X size={14} />
          </button>
        </div>
      )}
      {!hasBackend && <div className="error-bar">브라우저 미리보기: 코어(IPC)가 없어 문서를 불러오지 않습니다. npm run tauri dev 로 실행하세요.</div>}
      <SlideShow />
      <ModePickDialog />
    </div>
  );
}

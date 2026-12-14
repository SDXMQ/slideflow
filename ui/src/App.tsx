import { useEffect, useState } from "react";
import { Lock, X } from "lucide-react";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebviewWindow } from "@tauri-apps/api/webviewWindow";
import { Canvas } from "./canvas/Canvas.tsx";
import { hashPassword } from "./editor/docTools.ts";
import { loadFileInfo } from "./editor/file.ts";
import { startSession } from "./editor/session.ts";
import { useGlobalShortcuts } from "./editor/shortcuts.ts";
import { editor, useEditor } from "./editor/store.ts";
import { api, hasBackend } from "./ipc.ts";
import { NotesPane } from "./shell/NotesPane.tsx";
import { HandoutMasterView, NotesMasterView, NotesPageView } from "./shell/NotesHandoutViews.tsx";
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
  const meta = useEditor((s) => s.doc?.meta);
  const title = meta?.title;
  const protectedFlag = !!(meta?.finalized || meta?.readOnly || meta?.passwordHash);
  const [unlockedFor, setUnlockedFor] = useState<string | null>(null);
  const [pwTry, setPwTry] = useState("");
  const lockSig = `${meta?.finalized ?? false}:${meta?.readOnly ?? false}:${meta?.passwordHash ?? ""}`;
  const showProtectBanner = protectedFlag && unlockedFor !== lockSig;

  useGlobalShortcuts();

  useEffect(() => {
    if (!hasBackend) return;
    api
      .runtimeCss()
      .then((runtimeCss) => useEditor.setState({ runtimeCss }))
      .catch((e) => editor().setError(String(e)));
    editor().refresh();
    loadFileInfo().catch(() => {});
    const stopSession = startSession();
    const myLabel = getCurrentWebviewWindow().label;
    const unlisten = listen<string>("sf:doc-changed", (ev) => {
      if (ev.payload !== myLabel) void editor().refresh();
    });
    return () => {
      stopSession();
      void unlisten.then((f) => f());
    };
  }, []);

  useEffect(() => {
    document.title = title ? `${title} - SlideFlow` : "SlideFlow";
  }, [title]);

  return (
    <div className="app">
      <TitleBar />
      <Ribbon />
      {showProtectBanner && (
        <div className="protect-bar">
          <span>
            <Lock size={14} />{" "}
            {meta?.finalized
              ? "작성자가 이 프레젠테이션을 최종본으로 표시했습니다."
              : meta?.passwordHash
                ? "편집 보호 암호가 설정된 문서입니다."
                : "읽기 전용으로 설정된 프레젠테이션입니다."}
          </span>
          <div className="protect-actions">
            {meta?.passwordHash && (
              <input
                type="password"
                value={pwTry}
                placeholder="암호 입력"
                onChange={(e) => setPwTry(e.target.value)}
              />
            )}
            <button
              type="button"
              className="fmt-btn"
              onClick={async () => {
                if (meta?.passwordHash) {
                  const h = await hashPassword(pwTry);
                  if (h !== meta.passwordHash) {
                    editor().setError("편집 보호 암호가 일치하지 않습니다.");
                    return;
                  }
                }
                setPwTry("");
                setUnlockedFor(lockSig);
              }}
            >
              계속 편집
            </button>
          </div>
        </div>
      )}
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
          {view === "notesPage" && <NotesPageView />}
          {view === "notesMaster" && <NotesMasterView />}
          {view === "handoutMaster" && <HandoutMasterView />}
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

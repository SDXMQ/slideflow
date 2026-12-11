import { Play, Redo2, Save, Undo2 } from "lucide-react";
import { useEditor } from "../editor/store.ts";
import { saveDocument } from "../editor/file.ts";
import { setAutoSave, useAutoSave } from "../editor/autoSave.ts";
import { CommandSearch } from "./CommandSearch.tsx";
import { ModeSwitch } from "./ModeSwitch.tsx";

/** 상단 제목 줄: 자동 저장 토글 + 빠른 실행(저장/실행 취소/다시 실행/처음부터 쇼) + 문서 제목 + 명령 검색 + 지금 모드 표시 */
export function TitleBar() {
  const title = useEditor((s) => s.doc?.meta.title ?? "SlideFlow");
  const status = useEditor((s) => s.status);
  const undo = useEditor((s) => s.undo);
  const redo = useEditor((s) => s.redo);
  const startShow = useEditor((s) => s.startShow);
  const autoSave = useAutoSave((s) => s.on);
  const hasPath = useEditor((s) => !!s.fileInfo.path);

  return (
    <header className="titlebar">
      <div className="brand" title="SlideFlow">
        <span className="brand-mark">S</span>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={autoSave}
        className={`autosave${autoSave ? " is-on" : ""}`}
        title={
          autoSave
            ? "자동 저장 켜짐: 바뀐 내용을 몇 초마다 이 파일에 저장합니다"
            : hasPath
              ? "자동 저장 꺼짐: 켜면 바뀐 내용을 몇 초마다 이 파일에 저장합니다"
              : "자동 저장 꺼짐: 켜면 먼저 저장할 위치를 고릅니다"
        }
        onClick={() => void setAutoSave(!autoSave)}
      >
        <span className="autosave-label">자동 저장</span>
        <span className="autosave-track">
          <span className="autosave-knob" />
        </span>
        <span className="autosave-state">{autoSave ? "켬" : "끔"}</span>
      </button>
      <div className="qat">
        <button type="button" className="qat-btn" title="저장 (Ctrl+S)" onClick={() => saveDocument()}>
          <Save size={16} />
        </button>
        <button type="button" className="qat-btn" title="실행 취소 (Ctrl+Z)" disabled={!status.canUndo} onClick={() => undo()}>
          <Undo2 size={16} />
        </button>
        <button type="button" className="qat-btn" title="다시 실행 (Ctrl+Y)" disabled={!status.canRedo} onClick={() => redo()}>
          <Redo2 size={16} />
        </button>
        <button type="button" className="qat-btn" title="처음부터 시작 (F5)" onClick={() => startShow("start")}>
          <Play size={16} />
        </button>
      </div>
      <div className="doc-title">
        {title}
        {status.dirty && <span className="dirty-dot" title="저장되지 않은 변경 사항">•</span>}
        <span className="app-name"> - SlideFlow</span>
      </div>
      <CommandSearch />
      <ModeSwitch />
    </header>
  );
}

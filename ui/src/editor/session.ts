import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { ask, message } from "@tauri-apps/plugin-dialog";
import { hasBackend } from "../ipc.ts";
import { openStartup, saveDocument, settle, type FileInfo, applyLoaded } from "./file.ts";
import { openBackstage, showStartScreen } from "../shell/backstage.ts";
import { editor } from "./store.ts";
import { AUTO_SAVE_MS, autoSaveTick } from "./autoSave.ts";

/**
 * 앱 세션: 시작 파일 열기(.sflow 파일 연결), 복구본 확인, 자동 저장(복구본·문서 파일), 닫을 때 저장 확인.
 * 복구본은 앱 데이터 폴더에만 쓰고 사용자의 파일은 건드리지 않는다 (src-tauri/src/session.rs).
 */

const AUTOSAVE_MS = 60_000;

interface RecoveryInfo {
  path: string | null;
  savedAt: number;
  title: string;
}

/** App 마운트 때 한 번. 정리 함수를 돌려준다. */
export function startSession(): () => void {
  if (!hasBackend) return () => {};
  // 시작 파일·복구 확인은 앱 수명 동안 한 번 (StrictMode 의 이중 마운트에도). 보조 창은 건너뛴다
  if (!initialized) initialized = true;
  else return attach();
  const isSecondary = window.location.hash === "#secondary";
  if (!isSecondary) {
    void (async () => {
      if (await openStartup()) return;
      const rec = await invoke<RecoveryInfo | null>("recovery_info").catch(() => null);
      // 연 파일도 복구본도 없으면 시작 화면 (옵션에서 끌 수 있다)
      if (!rec) {
        if (showStartScreen()) openBackstage("file", "home");
        return;
      }
      const when = new Date(rec.savedAt).toLocaleString();
      const ok = await ask(`지난번에 저장하지 않고 끝난 "${rec.title}" 문서가 있습니다 (${when} 자동 저장). 복구할까요?`, {
        title: "SlideFlow 복구",
        kind: "info",
        okLabel: "복구",
        cancelLabel: "버리기",
      });
      if (ok) await applyLoaded(await invoke<FileInfo>("restore_recovery"));
      else {
        await invoke("clear_recovery");
        if (showStartScreen()) openBackstage("file", "home");
      }
    })();
  }

  return attach();
}

let initialized = false;

/** 자동 저장 타이머와 닫기 요청 리스너 */
function attach(): () => void {
  const timer = setInterval(() => {
    if (editor().status.dirty) invoke("autosave").catch(() => {});
  }, AUTOSAVE_MS);
  // 제목 표시줄의 자동 저장이 켜져 있으면 문서 파일에도 저장 (editor/autoSave.ts)
  const fileTimer = setInterval(() => void autoSaveTick(), AUTO_SAVE_MS);

  const unlisten = listen("sf:close-requested", () => void confirmClose());

  return () => {
    clearInterval(timer);
    clearInterval(fileTimer);
    void unlisten.then((f) => f());
  };
}

let closing = false;

/** 저장하지 않은 변경이 있을 때 창 닫기: 저장 / 저장 안 함 / 취소 */
async function confirmClose() {
  if (closing) return;
  closing = true;
  try {
    // 텍스트·노트 편집 중이면 먼저 커밋한다. 셸은 편집 중이면 문서가 깨끗해도 여기로 묻는다.
    await settle();
    if (!editor().status.dirty) {
      await invoke("quit_app");
      return;
    }
    const answer = await message("저장하지 않은 변경 사항이 있습니다. 닫기 전에 저장할까요?", {
      title: "SlideFlow",
      kind: "warning",
      buttons: { yes: "저장", no: "저장 안 함", cancel: "취소" },
    });
    if (answer === "저장" || answer === "Yes") {
      if (await saveDocument()) await invoke("quit_app");
    } else if (answer === "저장 안 함" || answer === "No") {
      await invoke("quit_app");
    }
  } finally {
    closing = false;
  }
}

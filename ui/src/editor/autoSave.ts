import { create } from "zustand";
import { saveDocument, saveDocumentAs } from "./file.ts";
import { editor } from "./store.ts";

/**
 * 자동 저장 (제목 표시줄 토글): 켜 두면 바뀐 내용을 몇 초마다 문서 파일(.sflow)에 직접 저장한다.
 * 꺼져 있어도 복구본은 따로 계속 만든다 (session.ts, 비정상 종료 때 복구).
 * 아직 저장한 적 없는 문서는 켤 때 저장 위치를 먼저 묻는다.
 */

const KEY = "sf.autoSave";
/** 확인 간격. 바뀐 것이 있을 때만 저장한다 */
export const AUTO_SAVE_MS = 15_000;

export const useAutoSave = create<{ on: boolean }>(() => ({ on: localStorage.getItem(KEY) === "1" }));

function store(on: boolean) {
  localStorage.setItem(KEY, on ? "1" : "0");
  useAutoSave.setState({ on });
}

/** 켜기·끄기. 저장 위치가 없으면 다른 이름으로 저장을 먼저 하고, 취소하면 꺼진 채로 둔다 */
export async function setAutoSave(on: boolean): Promise<void> {
  if (on && !editor().fileInfo.path && !(await saveDocumentAs())) return;
  store(on);
}

let saving = false;

/** 세션 타이머가 부른다. 켜져 있고 저장 위치가 있고 바뀐 것이 있으면 저장 */
export async function autoSaveTick(): Promise<void> {
  const st = editor();
  // 글자를 입력하는 중에는 건너뛴다 (편집을 끊지 않게, 다음 확인 때 저장)
  if (saving || !useAutoSave.getState().on || !st.fileInfo.path || !st.status.dirty || st.editingTextId) return;
  saving = true;
  try {
    if (!(await saveDocument())) {
      store(false);
      st.setError("자동 저장에 실패해서 자동 저장을 껐습니다. 파일 위치를 확인한 뒤 다시 켜 주세요.");
    }
  } finally {
    saving = false;
  }
}

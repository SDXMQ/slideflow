import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";

/**
 * 아직 커밋하지 않은 편집 (캔버스 텍스트 편집기, 발표자 노트).
 * 이 편집들은 초점을 잃을 때 한 번 커밋한다 (DESIGN §3). 그래서 저장·쇼 시작·닫기처럼
 * 초점이 움직이지 않는 동작 전에는 `flushPendingEdits()` 로 먼저 커밋해야 입력이 사라지지 않는다.
 */

type Flusher = () => Promise<unknown> | void;

const flushers = new Set<Flusher>();

/** 편집기가 열릴 때 등록하고, 돌려받은 함수로 해제한다. */
export function registerPendingEdit(flush: Flusher): () => void {
  flushers.add(flush);
  syncEditing();
  return () => {
    flushers.delete(flush);
    syncEditing();
  };
}

/** 열린 편집기들의 바뀐 내용을 지금 커밋한다. 편집기는 열린 채로 둔다. */
export async function flushPendingEdits(): Promise<void> {
  await Promise.all([...flushers].map((f) => f()));
}

// 문서가 깨끗해도 편집 중이면 창을 닫기 전에 프런트에 묻도록 셸에 알린다 (src-tauri session::set_editing).
let reported = false;
function syncEditing() {
  const editing = flushers.size > 0;
  if (!hasBackend || editing === reported) return;
  reported = editing;
  invoke("set_editing", { editing }).catch(() => {});
}

import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { hasBackend } from "../ipc.ts";
import type { Element, Theme } from "../model.ts";
import { flushPendingEdits } from "./pending.ts";
import { editor, useEditor } from "./store.ts";

/** 파일 동작 (저장/열기/내보내기). 대화상자와 경로 검증·읽기·쓰기는 코어(Rust)가 맡는다. */

export interface FileInfo {
  path: string | null;
  fromHtml: boolean;
}

/** 열린 텍스트·노트 편집을 커밋하고, 보낸 명령이 모두 반영될 때까지 기다린다 (저장·내보내기 전에) */
export async function settle() {
  await flushPendingEdits();
  await editor().whenIdle();
}

function setInfo(info: FileInfo) {
  useEditor.setState({ fileInfo: info });
}

/** 코어가 문서를 바꾼 뒤 화면 상태를 맞춘다 (열기·새로 만들기·복구) */
export async function applyLoaded(info: FileInfo) {
  setInfo(info);
  useEditor.setState({ currentSlideId: null, selection: [], editingTextId: null });
  await editor().refresh(true);
  if (info.fromHtml) editor().setError("HTML에서 연 문서입니다. 이미지가 원본 해상도가 아닐 수 있으니 프로젝트 파일(.sflow)로 저장하세요.");
}

/** 저장되지 않은 변경이 있으면 버릴지 묻는다. 계속해도 되면 true */
async function confirmDiscard(): Promise<boolean> {
  await settle();
  if (!editor().status.dirty) return true;
  return ask("저장하지 않은 변경 사항이 있습니다. 버리고 계속할까요?", { title: "SlideFlow", kind: "warning", okLabel: "버리기", cancelLabel: "취소" });
}

export async function loadFileInfo() {
  if (hasBackend) setInfo(await invoke<FileInfo>("file_info"));
}

/** 새 문서. 서식 파일이면 테마와 첫 슬라이드 요소를 함께 넘긴다. 만들었으면 true */
export async function newDocument(template?: { theme?: Theme; elements?: Element[] }): Promise<boolean> {
  if (!hasBackend || !(await confirmDiscard())) return false;
  try {
    await applyLoaded(await invoke<FileInfo>("new_document", { theme: template?.theme ?? null, elements: template?.elements ?? null }));
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** 문서 닫기 = 저장 여부를 묻고 빈 문서로 */
export const closeDocument = () => newDocument();

// ---------- 최근 항목 (시작 화면) ----------

export interface RecentFile {
  path: string;
  name: string;
  folder: string;
  openedAt: number;
  modified: number | null;
  exists: boolean;
  pinned: boolean;
}

export const recentFiles = () => (hasBackend ? invoke<RecentFile[]>("recent_files") : Promise.resolve([]));
export const setRecentPinned = (path: string, pinned: boolean) => invoke("set_recent_pinned", { path, pinned });
export const removeRecent = (path: string) => invoke("remove_recent", { path });

/** 열기 대화상자. 열었으면 true */
export async function openDocument(): Promise<boolean> {
  if (!hasBackend || !(await confirmDiscard())) return false;
  try {
    const info = await invoke<FileInfo | null>("open_document_dialog");
    if (!info) return false;
    await applyLoaded(info);
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** 최근 항목에서 열기 (저장 여부를 먼저 묻는다) */
export async function openRecent(path: string): Promise<boolean> {
  if (!hasBackend || !(await confirmDiscard())) return false;
  try {
    await applyLoaded(await invoke<FileInfo>("open_recent_document", { path }));
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** 실행 인자로 전달된 시작 파일 열기 (있으면 true) */
export async function openStartup(): Promise<boolean> {
  if (!hasBackend) return false;
  try {
    const info = await invoke<FileInfo | null>("open_startup_document");
    if (!info) return false;
    await applyLoaded(info);
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** 저장 (경로가 없으면 다른 이름으로 저장). 성공하면 true */
export async function saveDocument(): Promise<boolean> {
  if (!hasBackend) return false;
  await settle();
  try {
    setInfo(await invoke<FileInfo>("save_document"));
    await editor().refresh();
    return true;
  } catch (e) {
    if (String(e).includes("NO_PATH")) return saveDocumentAs();
    editor().setError(String(e));
    return false;
  }
}

export async function saveDocumentAs(): Promise<boolean> {
  if (!hasBackend) return false;
  await settle();
  try {
    const info = await invoke<FileInfo | null>("save_document_as");
    if (!info) return false;
    setInfo(info);
    await editor().refresh();
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** 웹사이트 zip 내보내기: index.html, css/, js/, assets/ 로 나눈다. 저장한 경로를 돌려준다. */
export async function exportSite(): Promise<string | null> {
  if (!hasBackend) return null;
  await settle();
  try {
    return await invoke<string | null>("export_site_dialog");
  } catch (e) {
    editor().setError(String(e));
    return null;
  }
}

/** imageQuality: WebP 재압축 품질 (1~100), null 이면 원본 이미지 그대로 */
export async function exportHtml(imageQuality: number | null = 85): Promise<string | null> {
  if (!hasBackend) return null;
  await settle();
  try {
    return await invoke<string | null>("export_html_dialog", { imageQuality });
  } catch (e) {
    editor().setError(String(e));
    return null;
  }
}

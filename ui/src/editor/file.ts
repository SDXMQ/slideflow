import { invoke } from "@tauri-apps/api/core";
import { ask, open, save } from "@tauri-apps/plugin-dialog";
import { hasBackend } from "../ipc.ts";
import { flushPendingEdits } from "./pending.ts";
import { editor, useEditor } from "./store.ts";

/** 파일 동작 (저장/열기/내보내기). 경로는 파일 대화상자로 고르고, 읽기·쓰기는 코어가 한다. */

export interface FileInfo {
  path: string | null;
  fromHtml: boolean;
}

const SFLOW = { name: "SlideFlow 프레젠테이션", extensions: ["sflow"] };
const HTML = { name: "HTML 프레젠테이션", extensions: ["html", "htm"] };
const ZIP = { name: "웹사이트 (zip)", extensions: ["zip"] };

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
  await editor().refresh();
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

export async function newDocument() {
  if (!hasBackend || !(await confirmDiscard())) return;
  await applyLoaded(await invoke<FileInfo>("new_document"));
}

export async function openDocument() {
  if (!hasBackend || !(await confirmDiscard())) return;
  const path = await open({ multiple: false, directory: false, filters: [{ name: "SlideFlow 파일", extensions: ["sflow", "html", "htm"] }, SFLOW, HTML] });
  if (typeof path === "string") await openDocumentAt(path);
}

/** 경로의 문서를 연다 (대화상자 없이: 파일 연결·복구 등) */
export async function openDocumentAt(path: string) {
  try {
    await applyLoaded(await invoke<FileInfo>("open_document", { path }));
  } catch (e) {
    editor().setError(String(e));
  }
}

/** 저장 (경로가 없으면 다른 이름으로 저장). 성공하면 true */
export async function saveDocument(): Promise<boolean> {
  if (!hasBackend) return false;
  await settle();
  try {
    setInfo(await invoke<FileInfo>("save_document", { path: null }));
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
  const title = editor().doc?.meta.title ?? "프레젠테이션";
  const path = await save({ defaultPath: `${title}.sflow`, filters: [SFLOW] });
  if (!path) return false;
  try {
    setInfo(await invoke<FileInfo>("save_document", { path }));
    await editor().refresh();
    return true;
  } catch (e) {
    editor().setError(String(e));
    return false;
  }
}

/** imageQuality: WebP 재압축 품질 (1~100), null 이면 원본 이미지 그대로 */
/** 웹사이트 zip 내보내기: index.html, css/, js/, assets/ 로 나눈다. 저장한 경로를 돌려준다. */
export async function exportSite(): Promise<string | null> {
  if (!hasBackend) return null;
  await settle();
  const title = editor().doc?.meta.title ?? "프레젠테이션";
  const path = await save({ defaultPath: `${title}.zip`, filters: [ZIP] });
  if (!path) return null;
  try {
    return await invoke<string>("export_site", { path });
  } catch (e) {
    editor().setError(String(e));
    return null;
  }
}

export async function exportHtml(imageQuality: number | null = 85): Promise<string | null> {
  if (!hasBackend) return null;
  await settle();
  const title = editor().doc?.meta.title ?? "프레젠테이션";
  const path = await save({ defaultPath: `${title}.html`, filters: [HTML] });
  if (!path) return null;
  try {
    return await invoke<string>("export_html", { path, imageQuality });
  } catch (e) {
    editor().setError(String(e));
    return null;
  }
}

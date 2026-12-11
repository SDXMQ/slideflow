/**
 * `@tauri-apps/plugin-dialog` 대신 쓰는 웹 shim.
 * - open: 브라우저 파일 선택 → 고른 파일을 가짜 경로로 돌려준다 (files.ts)
 * - save: 경로를 고를 수 없으니 기본 이름을 그대로 돌려주고, 저장할 때 그 이름으로 내려받는다
 * - ask / message: 브라우저 확인 창
 */
import { keepPicked, pickFile } from "../files.ts";

interface Filter {
  name: string;
  extensions: string[];
}

export interface OpenDialogOptions {
  multiple?: boolean;
  directory?: boolean;
  filters?: Filter[];
}

export interface SaveDialogOptions {
  defaultPath?: string;
  filters?: Filter[];
}

export interface MessageDialogOptions {
  title?: string;
  kind?: "info" | "warning" | "error";
  okLabel?: string;
  cancelLabel?: string;
  buttons?: unknown;
}

export async function open(options: OpenDialogOptions = {}): Promise<string | null> {
  const exts = [...new Set((options.filters ?? []).flatMap((f) => f.extensions))];
  const file = await pickFile(exts.map((e) => `.${e}`).join(","));
  return file ? keepPicked(file) : null;
}

export async function save(options: SaveDialogOptions = {}): Promise<string | null> {
  const ext = options.filters?.[0]?.extensions[0];
  return options.defaultPath ?? (ext ? `프레젠테이션.${ext}` : "프레젠테이션");
}

export async function ask(msg: string, _options?: MessageDialogOptions | string): Promise<boolean> {
  return window.confirm(msg);
}

export async function confirm(msg: string, _options?: MessageDialogOptions | string): Promise<boolean> {
  return window.confirm(msg);
}

/** 버튼이 여럿인 경우(닫기 확인)는 웹에서 생기지 않는다. 확인 = Yes, 취소 = No */
export async function message(msg: string, options?: MessageDialogOptions | string): Promise<string> {
  if (typeof options === "object" && options?.buttons) return window.confirm(msg) ? "Yes" : "No";
  window.alert(msg);
  return "Ok";
}

/** `@tauri-apps/api/core` 대신 쓰는 웹 shim. invoke 는 WebAssembly 코어를 부른다. */
import { call } from "../backend.ts";

export interface InvokeOptions {
  headers?: Record<string, string> | Headers;
}

/** ui 의 hasBackend 가 true 가 되도록: 웹에서도 코어가 있다 */
export function isTauri(): boolean {
  return true;
}

export function invoke<T>(cmd: string, args?: Record<string, unknown> | Uint8Array | ArrayBuffer | number[], options?: InvokeOptions): Promise<T> {
  const h = options?.headers;
  const headers: Record<string, string> = h instanceof Headers ? Object.fromEntries(h.entries()) : { ...(h ?? {}) };
  return call<T>(cmd, args, headers);
}

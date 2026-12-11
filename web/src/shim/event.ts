/**
 * `@tauri-apps/api/event` 대신 쓰는 웹 shim. 데스크톱의 창 닫기 이벤트(sf:close-requested)는
 * 브라우저에 없으므로 아무것도 오지 않는다 (저장 안 한 변경은 beforeunload 로 경고한다).
 */
export type UnlistenFn = () => void;

export async function listen<T>(_event: string, _handler: (e: { payload: T }) => void): Promise<UnlistenFn> {
  return () => {};
}

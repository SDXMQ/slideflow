/**
 * 화면 모드 저장값 (store 를 가져오지 않는 순수 모듈: store.ts 가 이 파일을 쓴다).
 * 설명은 mode.ts 참고.
 */
export type UiMode = "easy" | "advanced";

/** 탭·작업 창이 어느 모드부터 보이는지. 없으면 두 모드 모두 */
export type UiLevel = "advanced";

export const MODE_STORAGE_KEY = "slideflow.uiMode";

/** 처음 실행하면 쉬운 모드. 저장된 값이 있으면 그것을 쓴다 */
export function loadMode(): UiMode {
  try {
    const v = globalThis.localStorage?.getItem(MODE_STORAGE_KEY);
    if (v === "easy" || v === "advanced") return v;
  } catch {
    // localStorage 를 못 쓰는 환경 (테스트 등)
  }
  return "easy";
}

export function saveMode(mode: UiMode) {
  try {
    globalThis.localStorage?.setItem(MODE_STORAGE_KEY, mode);
  } catch {
    // 무시: 다음 실행 때 기본값으로 돌아갈 뿐
  }
}

export const MODE_ASK_KEY = "slideflow.askModeOnNew";

/** 새 프레젠테이션을 만들 때 모드를 물을지 (기본: 묻는다. "다시 묻지 않기"를 고르면 끈다) */
export function loadAskMode(): boolean {
  try {
    return globalThis.localStorage?.getItem(MODE_ASK_KEY) !== "0";
  } catch {
    return true;
  }
}

export function saveAskMode(ask: boolean) {
  try {
    globalThis.localStorage?.setItem(MODE_ASK_KEY, ask ? "1" : "0");
  } catch {
    // 무시
  }
}

/** 이 수준의 기능이 지금 모드에서 보이는지 */
export function isVisibleIn(mode: UiMode, level?: UiLevel): boolean {
  return level !== "advanced" || mode === "advanced";
}

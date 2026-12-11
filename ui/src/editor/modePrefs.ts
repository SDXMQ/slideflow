/**
 * 화면 모드 저장값 (store 를 가져오지 않는 순수 모듈: store.ts 가 이 파일을 쓴다).
 * 설명은 mode.ts 참고.
 */
export type UiMode = "presentation" | "frontend";

/** 탭·작업 창이 어느 모드부터 보이는지. 없으면 두 모드 모두 */
export type UiLevel = "frontend";

export const MODE_STORAGE_KEY = "slideflow.uiMode";

/**
 * 저장된 값을 지금 모드 이름으로 바꾼다. 예전 이름("easy" 쉬운 모드, "advanced" 고급 모드)도 읽는다.
 * 알 수 없는 값이면 null.
 */
export function normalizeMode(v: unknown): UiMode | null {
  if (v === "presentation" || v === "easy") return "presentation";
  if (v === "frontend" || v === "advanced") return "frontend";
  return null;
}

/** 처음 실행하면 프레젠테이션 모드. 저장된 값이 있으면 그것을 쓴다 (옛 이름이면 새 이름으로 다시 저장) */
export function loadMode(): UiMode {
  try {
    const raw = globalThis.localStorage?.getItem(MODE_STORAGE_KEY);
    const mode = normalizeMode(raw);
    if (mode) {
      if (raw !== mode) saveMode(mode);
      return mode;
    }
  } catch {
    // localStorage 를 못 쓰는 환경 (테스트 등)
  }
  return "presentation";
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

/** 이 수준의 기능이 지금 모드에서 보이는지 (프론트엔드 모드는 프레젠테이션 모드의 기능을 모두 포함한다) */
export function isVisibleIn(mode: UiMode, level?: UiLevel): boolean {
  return level !== "frontend" || mode === "frontend";
}

import { editor } from "./store.ts";

/**
 * 파일 동작 (저장/열기/내보내기). 파일 탭 단계에서 코어 .sflow 저장과
 * 파일 대화상자로 연결한다. 지금은 안내만 표시한다.
 */
export async function saveDocument() {
  editor().setError("저장 기능은 곧 연결됩니다 (파일 탭).");
}

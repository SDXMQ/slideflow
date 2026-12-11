import { create } from "zustand";

/** 슬라이드 쇼 UI 설정 (문서에 저장하지 않는 것). 반복 재생·발표 도구는 문서의 show 설정 */
interface ShowPrefs {
  /** 발표자 보기 사용 */
  presenter: boolean;
  setPresenter: (v: boolean) => void;
  /** 모니터가 둘 이상이면 쇼를 다른 모니터의 창에 띄우고 이 창은 발표자 보기 */
  secondScreen: boolean;
  setSecondScreen: (v: boolean) => void;
  /** 발표자 보기 노트 글자 크기 (px) */
  notesSize: number;
  setNotesSize: (v: number) => void;
}

const KEY = "slideflow.showPrefs";

function load(): Partial<Pick<ShowPrefs, "secondScreen" | "notesSize">> {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
    return {
      secondScreen: typeof v.secondScreen === "boolean" ? v.secondScreen : undefined,
      notesSize: typeof v.notesSize === "number" ? v.notesSize : undefined,
    };
  } catch {
    return {};
  }
}

function save(p: Pick<ShowPrefs, "secondScreen" | "notesSize">) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(p));
  } catch {
    // 저장소를 못 쓰는 환경
  }
}

export const NOTES_MIN = 12;
export const NOTES_MAX = 48;
const saved = load();

export const useShowPrefs = create<ShowPrefs>()((set, get) => ({
  presenter: false,
  setPresenter: (presenter) => set({ presenter }),
  secondScreen: saved.secondScreen ?? true,
  setSecondScreen: (secondScreen) => {
    set({ secondScreen });
    save({ secondScreen, notesSize: get().notesSize });
  },
  notesSize: saved.notesSize ?? 18,
  setNotesSize: (v) => {
    const notesSize = Math.max(NOTES_MIN, Math.min(NOTES_MAX, Math.round(v)));
    set({ notesSize });
    save({ secondScreen: get().secondScreen, notesSize });
  },
}));

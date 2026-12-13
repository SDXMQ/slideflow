import { create } from "zustand";

export type CaptionPos = "bottom" | "top";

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
  /** 실시간 음성 자막 사용 */
  captions: boolean;
  setCaptions: (v: boolean) => void;
  /** 자막 음성 인식 언어 */
  captionLang: string;
  setCaptionLang: (v: string) => void;
  /** 자막 위치 */
  captionPos: CaptionPos;
  setCaptionPos: (v: CaptionPos) => void;
}

const KEY = "slideflow.showPrefs";

type SavedPrefs = Pick<ShowPrefs, "secondScreen" | "notesSize" | "captions" | "captionLang" | "captionPos">;

function load(): Partial<SavedPrefs> {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "{}");
    return {
      secondScreen: typeof v.secondScreen === "boolean" ? v.secondScreen : undefined,
      notesSize: typeof v.notesSize === "number" ? v.notesSize : undefined,
      captions: typeof v.captions === "boolean" ? v.captions : undefined,
      captionLang: typeof v.captionLang === "string" ? v.captionLang : undefined,
      captionPos: v.captionPos === "top" || v.captionPos === "bottom" ? v.captionPos : undefined,
    };
  } catch {
    return {};
  }
}

function save(p: SavedPrefs) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(p));
  } catch {
    // 저장소를 못 쓰는 환경
  }
}

export const NOTES_MIN = 12;
export const NOTES_MAX = 48;
const saved = load();

const snapshot = (s: ShowPrefs): SavedPrefs => ({
  secondScreen: s.secondScreen,
  notesSize: s.notesSize,
  captions: s.captions,
  captionLang: s.captionLang,
  captionPos: s.captionPos,
});

export const useShowPrefs = create<ShowPrefs>()((set, get) => ({
  presenter: false,
  setPresenter: (presenter) => set({ presenter }),
  secondScreen: saved.secondScreen ?? true,
  setSecondScreen: (secondScreen) => {
    set({ secondScreen });
    save(snapshot(get()));
  },
  notesSize: saved.notesSize ?? 18,
  setNotesSize: (v) => {
    const notesSize = Math.max(NOTES_MIN, Math.min(NOTES_MAX, Math.round(v)));
    set({ notesSize });
    save(snapshot(get()));
  },
  captions: saved.captions ?? false,
  setCaptions: (captions) => {
    set({ captions });
    save(snapshot(get()));
  },
  captionLang: saved.captionLang ?? "ko-KR",
  setCaptionLang: (captionLang) => {
    set({ captionLang });
    save(snapshot(get()));
  },
  captionPos: saved.captionPos ?? "bottom",
  setCaptionPos: (captionPos) => {
    set({ captionPos });
    save(snapshot(get()));
  },
}));

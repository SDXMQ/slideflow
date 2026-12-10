import { create } from "zustand";

/** 슬라이드 쇼 UI 설정 (문서에 저장하지 않는 것). 반복 재생은 문서의 show.loopUntilEsc */
interface ShowPrefs {
  /** 발표자 보기 사용 */
  presenter: boolean;
  setPresenter: (v: boolean) => void;
}

export const useShowPrefs = create<ShowPrefs>()((set) => ({
  presenter: false,
  setPresenter: (presenter) => set({ presenter }),
}));

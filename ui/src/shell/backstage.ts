import { create } from "zustand";

/**
 * 백스테이지(파일 탭) 열림 상태. 리본 탭 바와 시작 화면(앱을 켜면 "홈" 페이지)이 같이 쓴다.
 * page 는 파일 탭 안의 쪽 (home·new·open·info·print·export·options).
 */
export const useBackstage = create<{ open: string | null; page: string }>(() => ({ open: null, page: "home" }));

export const openBackstage = (id = "file", page?: string) => useBackstage.setState((s) => ({ open: id, page: page ?? (s.open ? s.page : "home") }));
export const closeBackstage = () => useBackstage.setState({ open: null });
export const setBackstagePage = (page: string) => useBackstage.setState({ page });

const START_KEY = "sf.showStartScreen";
/** 앱을 켤 때 시작 화면을 보일지 (옵션) */
export const showStartScreen = () => localStorage.getItem(START_KEY) !== "0";
export const setShowStartScreen = (on: boolean) => localStorage.setItem(START_KEY, on ? "1" : "0");

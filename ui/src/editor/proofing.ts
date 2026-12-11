import { create } from "zustand";

/**
 * 언어 교정 설정 (검토 탭). 맞춤법 검사는 WebView(Windows는 WebView2) 내장 검사기를 쓴다:
 * 틀린 단어에 빨간 물결 밑줄이 생기고, 오른쪽 클릭하면 고칠 단어가 나온다.
 * 이 설정은 문서가 아니라 이 PC 의 편집기 설정이라 localStorage 에 둔다.
 */
export interface ProofingState {
  /** 텍스트 편집·노트·개요 보기에서 맞춤법 검사 */
  spellcheck: boolean;
  /** 검사 언어 (HTML lang 값) */
  lang: string;
  setSpellcheck: (on: boolean) => void;
  setLang: (lang: string) => void;
}

const KEY = "slideflow.proofing";

export const PROOFING_LANGS: { value: string; label: string }[] = [
  { value: "ko", label: "한국어" },
  { value: "en-US", label: "영어(미국)" },
  { value: "en-GB", label: "영어(영국)" },
  { value: "ja", label: "일본어" },
];

function load(): { spellcheck: boolean; lang: string } {
  try {
    const v = JSON.parse(globalThis.localStorage?.getItem(KEY) ?? "null");
    if (v && typeof v.spellcheck === "boolean" && typeof v.lang === "string") return v;
  } catch {
    // 기본값
  }
  return { spellcheck: true, lang: "ko" };
}

function save(s: { spellcheck: boolean; lang: string }) {
  try {
    globalThis.localStorage?.setItem(KEY, JSON.stringify(s));
  } catch {
    // 다음 실행 때 기본값
  }
}

export const useProofing = create<ProofingState>()((set, get) => ({
  ...load(),
  setSpellcheck: (spellcheck) => {
    set({ spellcheck });
    save({ spellcheck, lang: get().lang });
  },
  setLang: (lang) => {
    set({ lang });
    save({ spellcheck: get().spellcheck, lang });
  },
}));

/** 편집 칸에 붙일 속성 (React: spellCheck/lang) */
export function proofingAttrs(s: Pick<ProofingState, "spellcheck" | "lang"> = useProofing.getState()) {
  return { spellcheck: s.spellcheck ? "true" : "false", lang: s.lang };
}

/**
 * 맞춤법 검사 (F7): 다음 텍스트 개체로 가서 편집을 연다. 편집 중인 글자에만 밑줄이 보이므로
 * 슬라이드를 차례로 돌며 텍스트 개체를 하나씩 열어 준다 (마지막 다음은 처음으로).
 * 반환: 연 개체가 있으면 true.
 */
export async function nextSpellTarget(): Promise<boolean> {
  const { editor } = await import("./store.ts");
  const s = editor();
  const doc = s.doc;
  if (!doc) return false;
  if (!useProofing.getState().spellcheck) useProofing.getState().setSpellcheck(true);
  const all: { slideId: string; elId: string }[] = [];
  for (const sl of doc.slides) for (const el of sl.elements) if (el.content.type === "text" && el.content.paragraphs.some((p) => p.runs.some((r) => r.text.trim()))) all.push({ slideId: sl.id, elId: el.id });
  if (!all.length) return false;
  const curId = s.editingTextId ?? s.selection[0] ?? null;
  let i = all.findIndex((t) => t.elId === curId);
  if (i < 0) {
    // 현재 슬라이드의 첫 텍스트부터
    const slideIdx = doc.slides.findIndex((x) => x.id === s.currentSlideId);
    i = all.findIndex((t) => doc.slides.findIndex((x) => x.id === t.slideId) >= Math.max(0, slideIdx)) - 1;
    if (i < -1) i = -1;
  }
  const next = all[(i + 1) % all.length];
  // 편집기를 먼저 닫아 지금 글자를 저장한 뒤 다음 개체를 연다 (편집기는 개체마다 새로 만든다)
  if (s.editingTextId) {
    s.setEditingText(null);
    await new Promise((r) => setTimeout(r, 0));
  }
  if (s.view !== "normal") s.setView("normal");
  if (s.currentSlideId !== next.slideId) s.selectSlide(next.slideId);
  s.setSelection([next.elId]);
  s.setEditingText(next.elId);
  return true;
}

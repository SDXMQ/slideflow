import { create } from "zustand";
import { insertElement, newElement, textContent, updateSelectedText } from "./actions.ts";
import { centered } from "./insert.ts";
import { editor, selectedElements } from "./store.ts";

interface SpeechRecResultEvent {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecInstance {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((e: SpeechRecResultEvent) => void) | null;
  onerror: ((e: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type SpeechRecCtor = new () => SpeechRecInstance;

function speechCtor(): SpeechRecCtor | null {
  const w = window as unknown as { SpeechRecognition?: SpeechRecCtor; webkitSpeechRecognition?: SpeechRecCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
}

export const DICTATION_LANGS: [string, string][] = [
  ["ko-KR", "한국어 (ko-KR)"],
  ["en-US", "영어 (en-US)"],
  ["ja-JP", "일본어 (ja-JP)"],
];

interface DictationState {
  listening: boolean;
  lang: string;
  interim: string;
  supported: boolean;
  setLang: (lang: string) => void;
  toggle: () => void;
  stop: () => void;
}

let activeRec: SpeechRecInstance | null = null;
let wantContinue = false;

async function appendDictatedText(raw: string) {
  const clean = raw.trim();
  if (!clean) return;
  const sel = selectedElements().filter((e) => e.content.type === "text");
  if (sel.length > 0) {
    await updateSelectedText((t) => {
      if (t.paragraphs.length === 0) {
        t.paragraphs.push({ runs: [{ text: clean }], align: "left" });
        return;
      }
      const lastP = t.paragraphs[t.paragraphs.length - 1];
      if (lastP.runs.length === 0) {
        lastP.runs.push({ text: clean });
      } else {
        const lastRun = lastP.runs[lastP.runs.length - 1];
        const sep = lastRun.text && !/[\s\n]$/.test(lastRun.text) ? " " : "";
        lastRun.text += sep + clean;
      }
    });
  } else {
    await insertElement(newElement({ type: "text", ...textContent(clean, { size: 32 }) }, centered(800, 140)));
  }
}

export const useDictation = create<DictationState>()((set, get) => ({
  listening: false,
  lang: "ko-KR",
  interim: "",
  supported: typeof window !== "undefined" && speechCtor() !== null,

  setLang: (lang) => {
    set({ lang });
    if (get().listening) {
      get().stop();
      setTimeout(() => get().toggle(), 50);
    }
  },

  stop: () => {
    wantContinue = false;
    try {
      activeRec?.stop();
    } catch {
      /* 이미 멈춘 경우 무시 */
    }
    activeRec = null;
    set({ listening: false, interim: "" });
  },

  toggle: () => {
    if (get().listening) {
      get().stop();
      return;
    }
    const Ctor = speechCtor();
    if (!Ctor) {
      editor().setError("이 환경에서는 음성 받아쓰기를 지원하지 않습니다.");
      return;
    }
    const rec = new Ctor();
    rec.lang = get().lang;
    rec.continuous = true;
    rec.interimResults = true;
    wantContinue = true;

    rec.onresult = (e) => {
      let interim = "";
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i];
        const text = res[0]?.transcript ?? "";
        if (res.isFinal) {
          void appendDictatedText(text);
        } else {
          interim += text;
        }
      }
      set({ interim });
    };
    rec.onerror = (e) => {
      if (e.error && e.error !== "aborted" && e.error !== "no-speech") {
        editor().setError(`받아쓰기 오류: ${e.error}`);
        wantContinue = false;
        set({ listening: false, interim: "" });
      }
    };
    rec.onend = () => {
      if (wantContinue) {
        try {
          rec.start();
          return;
        } catch {
          /* 재시작 실패 시 종료 */
        }
      }
      activeRec = null;
      set({ listening: false, interim: "" });
    };

    try {
      activeRec = rec;
      rec.start();
      set({ listening: true, interim: "" });
    } catch (e) {
      activeRec = null;
      wantContinue = false;
      editor().setError(`받아쓰기를 시작할 수 없습니다: ${e}`);
    }
  },
}));

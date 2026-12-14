import { useEffect, useState } from "react";
import { Captions, X } from "lucide-react";
import type { CaptionPos } from "./showPrefs.ts";

interface SpeechAlt {
  transcript: string;
}
interface SpeechRes {
  isFinal: boolean;
  0: SpeechAlt;
}
interface SpeechEv {
  resultIndex: number;
  results: ArrayLike<SpeechRes>;
}
interface SpeechRec {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  onresult: ((e: SpeechEv) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}
type SpeechCtor = new () => SpeechRec;

function speechCtor(): SpeechCtor | null {
  const w = window as unknown as Record<string, unknown>;
  const ctor = w.SpeechRecognition ?? w.webkitSpeechRecognition;
  return typeof ctor === "function" ? (ctor as SpeechCtor) : null;
}

/** 슬라이드 쇼 실시간 음성 자막 오버레이 (Web Speech API, 미지원 환경에서는 안내만 표시) */
export function LiveCaptions({
  active,
  lang,
  pos,
  onClose,
}: {
  active: boolean;
  lang: string;
  pos: CaptionPos;
  onClose: () => void;
}) {
  const [finalText, setFinalText] = useState("");
  const [interimText, setInterimText] = useState("");
  const [status, setStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!active) return;
    setFinalText("");
    setInterimText("");
    setStatus(null);

    const Ctor = speechCtor();
    if (!Ctor) {
      setStatus("이 환경에서는 실시간 음성 자막을 사용할 수 없습니다.");
      return;
    }

    let stopped = false;
    let rec: SpeechRec | null = null;
    try {
      rec = new Ctor();
      rec.continuous = true;
      rec.interimResults = true;
      rec.lang = lang || "ko-KR";
      rec.onresult = (e) => {
        let fin = "";
        let cur = "";
        for (let i = 0; i < e.results.length; i++) {
          const item = e.results[i];
          const text = item?.[0]?.transcript ?? "";
          if (item?.isFinal) fin += text + " ";
          else cur += text;
        }
        setFinalText(fin.trim().slice(-140));
        setInterimText(cur.trim());
      };
      rec.onerror = (e) => {
        if (e.error === "not-allowed" || e.error === "service-not-allowed") {
          setStatus("마이크 권한이 허용되지 않았습니다.");
          stopped = true;
        } else if (e.error !== "no-speech" && e.error !== "aborted") {
          setStatus(`음성 인식 오류 (${e.error})`);
        }
      };
      rec.onend = () => {
        if (!stopped && rec) {
          try {
            rec.start();
          } catch {
            // 이미 중지 중
          }
        }
      };
      rec.start();
    } catch {
      setStatus("음성 인식을 시작하지 못했습니다.");
    }

    return () => {
      stopped = true;
      if (rec) {
        rec.onend = null;
        try {
          rec.stop();
        } catch {
          // 무시
        }
      }
    };
  }, [active, lang]);

  if (!active) return null;

  const line = status ?? ([finalText, interimText].filter(Boolean).join(" ") || "말씀하시면 여기에 실시간 자막이 표시됩니다…");

  return (
    <div className={`ss-captions is-${pos}`} aria-live="polite" onClick={(e) => e.stopPropagation()}>
      <Captions size={15} className="ss-captions-icon" />
      <span className="ss-captions-text">{line}</span>
      <button type="button" className="ss-captions-close" title="자막 끄기" onClick={onClose}>
        <X size={14} />
      </button>
    </div>
  );
}

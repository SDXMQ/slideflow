import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Disc, Mic, Pause, Play, Square, Video, X } from "lucide-react";
import { formatRecTime } from "../../editor/captureUtils.ts";
import { insertMediaFile } from "../../editor/insert.ts";
import { editor } from "../../editor/store.ts";

/** 화면 녹화(getDisplayMedia) 또는 오디오 단독 녹음(getUserMedia) 대화상자 */
export function ScreenRecordDialog({ mode, onClose }: { mode: "screen" | "audio"; onClose: () => void }) {
  const [state, setState] = useState<"idle" | "recording" | "paused">("idle");
  const [elapsedMs, setElapsedMs] = useState(0);
  const [err, setErr] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const previewRef = useRef<HTMLVideoElement>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const sinceRef = useRef(0);
  const accumRef = useRef(0);
  const openRef = useRef(true);

  const stopTracks = () => {
    streamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        /* 무시 */
      }
    });
    streamRef.current = null;
    if (previewRef.current) previewRef.current.srcObject = null;
  };

  useEffect(() => {
    openRef.current = true;
    return () => {
      openRef.current = false;
      stopTracks();
    };
  }, []);

  useEffect(() => {
    if (state !== "recording") return;
    const t = setInterval(() => {
      setElapsedMs(accumRef.current + (performance.now() - sinceRef.current));
    }, 200);
    return () => clearInterval(t);
  }, [state]);

  const startRecording = async () => {
    setErr(null);
    const md = navigator.mediaDevices;
    if (!md) {
      setErr("이 환경에서는 미디어 녹화를 지원하지 않습니다.");
      return;
    }
    try {
      let stream: MediaStream;
      if (mode === "screen") {
        if (!md.getDisplayMedia) throw new Error("화면 공유 API를 사용할 수 없습니다.");
        stream = await md.getDisplayMedia({ video: true, audio: true });
      } else {
        if (!md.getUserMedia) throw new Error("마이크 API를 사용할 수 없습니다.");
        stream = await md.getUserMedia({ audio: true, video: false });
      }
      streamRef.current = stream;
      // 권한을 묻는 사이 창을 닫았으면 녹화를 시작하지 않는다
      if (!openRef.current) return stopTracks();
      if (mode === "screen" && previewRef.current) {
        previewRef.current.srcObject = stream;
        void previewRef.current.play().catch(() => {});
      }
      const mime =
        mode === "screen"
          ? MediaRecorder.isTypeSupported("video/webm;codecs=vp9")
            ? "video/webm;codecs=vp9"
            : "video/webm"
          : MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
            ? "audio/webm;codecs=opus"
            : "audio/webm";
      const mr = MediaRecorder.isTypeSupported(mime) ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      // 화면 공유 중 사용자가 시스템 바의 "공유 중지"를 눌렀을 때 처리
      stream.getVideoTracks()[0]?.addEventListener("ended", () => {
        if (recorderRef.current && recorderRef.current.state !== "inactive") {
          void finishAndInsert();
        }
      });
      recorderRef.current = mr;
      accumRef.current = 0;
      sinceRef.current = performance.now();
      setElapsedMs(0);
      mr.start(250);
      setState("recording");
    } catch (e) {
      stopTracks();
      if (e instanceof DOMException && (e.name === "NotAllowedError" || e.name === "AbortError")) return;
      setErr(String(e));
    }
  };

  const togglePause = () => {
    const mr = recorderRef.current;
    if (!mr) return;
    if (state === "recording") {
      accumRef.current += performance.now() - sinceRef.current;
      mr.pause();
      setState("paused");
    } else if (state === "paused") {
      sinceRef.current = performance.now();
      mr.resume();
      setState("recording");
    }
  };

  const finishAndInsert = async () => {
    const mr = recorderRef.current;
    if (!mr) return;
    setSaving(true);
    try {
      const blob = await new Promise<Blob>((resolve) => {
        const type = mr.mimeType || (mode === "screen" ? "video/webm" : "audio/webm");
        if (mr.state === "inactive") {
          resolve(new Blob(chunksRef.current, { type }));
          return;
        }
        mr.onstop = () => resolve(new Blob(chunksRef.current, { type }));
        mr.stop();
      });
      stopTracks();
      recorderRef.current = null;
      if (blob.size > 0) {
        const ext = "webm";
        const kind = mode === "screen" ? "video" : "audio";
        const file = new File([blob], `${mode === "screen" ? "screen-record" : "audio-record"}-${Date.now()}.${ext}`, {
          type: blob.type || (mode === "screen" ? "video/webm" : "audio/webm"),
        });
        await insertMediaFile(kind, file);
      }
      onClose();
    } catch (e) {
      editor().setError(`녹화 저장 실패: ${e}`);
      setSaving(false);
    }
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && state === "idle" && onClose()}>
      <div className="ins-modal rec-dialog" role="dialog" aria-label={mode === "screen" ? "화면 녹화" : "오디오 녹음"}>
        <div className="ins-modal-title">
          <span>
            {mode === "screen" ? <Video size={16} /> : <Mic size={16} />}{" "}
            {mode === "screen" ? "화면 녹화" : "오디오 녹음"}
          </span>
          <button
            type="button"
            className="icon-btn"
            onClick={() => {
              stopTracks();
              onClose();
            }}
            title="닫기"
          >
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body rec-body">
          {mode === "screen" && (
            <div className="rec-preview-box">
              <video ref={previewRef} muted playsInline className="rec-preview-video" />
              {state === "idle" && <span className="rec-preview-hint">녹화를 시작하면 캡처할 화면이나 창을 고릅니다</span>}
            </div>
          )}
          <div className="rec-controls">
            <span className="rec-clock">{formatRecTime(elapsedMs)}</span>
            {state === "idle" ? (
              <button type="button" className="ins-btn is-primary" disabled={saving} onClick={() => void startRecording()}>
                <Disc size={14} /> {mode === "screen" ? "녹화 시작" : "녹음 시작"}
              </button>
            ) : (
              <>
                <button type="button" className="ins-btn" disabled={saving} onClick={togglePause}>
                  {state === "paused" ? <Play size={14} /> : <Pause size={14} />} {state === "paused" ? "계속" : "일시 중지"}
                </button>
                <button type="button" className="ins-btn is-primary" disabled={saving} onClick={() => void finishAndInsert()}>
                  <Square size={14} /> {saving ? "삽입 중…" : "완료 및 슬라이드에 넣기"}
                </button>
              </>
            )}
          </div>
          {err && <p className="ins-error">{err}</p>}
        </div>
      </div>
    </div>,
    document.body,
  );
}

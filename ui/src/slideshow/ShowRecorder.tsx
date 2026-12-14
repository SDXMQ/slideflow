import { useEffect, useRef, useState } from "react";
import { ask } from "@tauri-apps/plugin-dialog";
import { ChevronRight, Mic, MicOff, Pause, Play, RotateCcw, Video, VideoOff, X } from "lucide-react";
import { create } from "zustand";
import { batch, newElement } from "../editor/actions.ts";
import { formatRecTime } from "../editor/captureUtils.ts";
import { addAsset } from "../editor/insert.ts";
import { editor } from "../editor/store.ts";
import type { Command, Id } from "../model.ts";
import { useRehearse } from "./Rehearsal.tsx";

interface ShowRecordState {
  active: boolean;
  withMic: boolean;
  withCamera: boolean;
  setActive: (v: boolean) => void;
  setWithMic: (v: boolean) => void;
  setWithCamera: (v: boolean) => void;
  startShowRecord: (from: "start" | "current") => void;
}

export const useShowRecord = create<ShowRecordState>()((set) => ({
  active: false,
  withMic: true,
  withCamera: false,
  setActive: (active) => set({ active }),
  setWithMic: (withMic) => set({ withMic }),
  setWithCamera: (withCamera) => set({ withCamera }),
  startShowRecord: (from) => {
    if (!editor().doc) return;
    useRehearse.getState().setActive(false);
    set({ active: true });
    editor().startShow(from);
  },
}));

async function saveRecordedShow(times: Record<Id, number>, audioBlobs: Record<Id, Blob>) {
  const doc = editor().doc;
  if (!doc) return;
  const totalMs = Object.values(times).reduce((a, b) => a + b, 0);
  const clipCount = Object.keys(audioBlobs).length;
  if (totalMs < 500 && clipCount === 0) return;

  const ok = await ask(
    `녹화 총 시간은 ${formatRecTime(totalMs)}(음성 설명 ${clipCount}건)입니다. 슬라이드에 녹화 시간과 음성 설명을 저장할까요?`,
    {
      title: "슬라이드 쇼 녹화",
      kind: "info",
      okLabel: "저장",
      cancelLabel: "저장 안 함",
    },
  ).catch(() => false);
  if (!ok) return;

  const commands: Command[] = [];
  for (const s of doc.slides) {
    if (times[s.id] !== undefined) {
      const ms = Math.max(1000, Math.round(times[s.id] / 100) * 100);
      commands.push({
        type: "setSlideTransition",
        slideId: s.id,
        transition: { ...s.transition, advanceAfterMs: ms },
      });
    }
    const blob = audioBlobs[s.id];
    if (blob && blob.size > 0) {
      try {
        const file = new File([blob], `narration-${s.id}.webm`, { type: blob.type || "audio/webm" });
        const asset = await addAsset(file, "audio");
        const el = newElement(
          {
            type: "audio",
            assetId: asset.id,
            media: { autoplay: true, start: "auto", hideWhileNotPlaying: true, loop: false },
          },
          { x: 40, y: 40, w: 64, h: 64, rotation: 0 },
        );
        el.name = "녹음 설명";
        commands.push({ type: "insertElement", slideId: s.id, index: null, element: { ...el, id: "" } });
      } catch (e) {
        editor().setError(`음성 설명 등록 실패: ${e}`);
      }
    }
  }
  if (commands.length) await editor().apply(commands.length === 1 ? commands[0] : batch(commands));
}

/** 슬라이드 쇼 녹화 상단 컨트롤 막대 + 마이크/카메라 PIP */
export function RecordBar({ slideId, ended, onNext }: { slideId: Id | undefined; ended: boolean; onNext: () => void }) {
  const withMic = useShowRecord((s) => s.withMic);
  const withCamera = useShowRecord((s) => s.withCamera);
  const [paused, setPaused] = useState(false);
  const pausedRef = useRef(false);
  const [, tick] = useState(0);

  const timesRef = useRef<Record<Id, number>>({});
  const audioBlobsRef = useRef<Record<Id, Blob>>({});
  const currentRef = useRef<Id | undefined>(slideId);
  const sinceRef = useRef(performance.now());

  const micStreamRef = useRef<MediaStream | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const camStreamRef = useRef<MediaStream | null>(null);
  const camVideoRef = useRef<HTMLVideoElement>(null);

  const flushTime = () => {
    const now = performance.now();
    const id = currentRef.current;
    if (id && !pausedRef.current) {
      timesRef.current[id] = (timesRef.current[id] ?? 0) + (now - sinceRef.current);
    }
    sinceRef.current = now;
  };

  const stopSegmentAudio = (): Promise<void> => {
    const mr = recorderRef.current;
    const prevId = currentRef.current;
    if (!mr) return Promise.resolve();
    recorderRef.current = null;
    return new Promise<void>((resolve) => {
      const done = () => {
        if (prevId && chunksRef.current.length) {
          const b = new Blob(chunksRef.current, { type: mr.mimeType || "audio/webm" });
          if (b.size > 0) audioBlobsRef.current[prevId] = b;
        }
        chunksRef.current = [];
        resolve();
      };
      if (mr.state === "inactive") return done();
      mr.onstop = done;
      try {
        mr.stop();
      } catch {
        done();
      }
    });
  };

  const startSegmentAudio = (id: Id | undefined) => {
    const stream = micStreamRef.current;
    if (!id || !stream || !useShowRecord.getState().withMic || pausedRef.current) return;
    try {
      const mr = new MediaRecorder(stream);
      chunksRef.current = [];
      mr.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorderRef.current = mr;
      mr.start(250);
    } catch {
      recorderRef.current = null;
    }
  };

  // 마이크 초기화
  useEffect(() => {
    let alive = true;
    if (!withMic || !navigator.mediaDevices?.getUserMedia) return;
    navigator.mediaDevices
      .getUserMedia({ audio: true, video: false })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        micStreamRef.current = s;
        if (!recorderRef.current && currentRef.current) startSegmentAudio(currentRef.current);
      })
      .catch(() => {});
    return () => {
      alive = false;
      micStreamRef.current?.getTracks().forEach((t) => t.stop());
      micStreamRef.current = null;
    };
  }, [withMic]);

  // 카메라 PIP 미리보기
  useEffect(() => {
    let alive = true;
    if (!withCamera || !navigator.mediaDevices?.getUserMedia) {
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
      return;
    }
    navigator.mediaDevices
      .getUserMedia({ video: true, audio: false })
      .then((s) => {
        if (!alive) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        camStreamRef.current = s;
        if (camVideoRef.current) {
          camVideoRef.current.srcObject = s;
          void camVideoRef.current.play().catch(() => {});
        }
      })
      .catch(() => {});
    return () => {
      alive = false;
      camStreamRef.current?.getTracks().forEach((t) => t.stop());
      camStreamRef.current = null;
    };
  }, [withCamera]);

  // 슬라이드 전환 시 시간과 음성 설명 분할 저장
  useEffect(() => {
    flushTime();
    const target = ended ? undefined : slideId;
    void stopSegmentAudio().then(() => {
      currentRef.current = target;
      startSegmentAudio(target);
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slideId, ended]);

  // 타이머 & 언마운트 시 정리 및 저장 확인
  useEffect(() => {
    const t = setInterval(() => tick((n) => n + 1), 250);
    return () => {
      clearInterval(t);
      flushTime();
      const snapTimes = { ...timesRef.current };
      void stopSegmentAudio().then(() => {
        useShowRecord.getState().setActive(false);
        void saveRecordedShow(snapTimes, { ...audioBlobsRef.current });
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const live = !pausedRef.current && currentRef.current ? performance.now() - sinceRef.current : 0;
  const slideMs = (currentRef.current ? (timesRef.current[currentRef.current] ?? 0) : 0) + live;
  const totalMs = Object.values(timesRef.current).reduce((a, b) => a + b, 0) + live;

  const togglePause = () => {
    flushTime();
    pausedRef.current = !pausedRef.current;
    setPaused(pausedRef.current);
    if (pausedRef.current) {
      void stopSegmentAudio();
    } else {
      startSegmentAudio(currentRef.current);
    }
  };

  const retrySlide = () => {
    if (!currentRef.current) return;
    sinceRef.current = performance.now();
    timesRef.current[currentRef.current] = 0;
    delete audioBlobsRef.current[currentRef.current];
    void stopSegmentAudio().then(() => startSegmentAudio(currentRef.current));
    tick((n) => n + 1);
  };

  return (
    <>
      <div className="rh-bar rec-bar" role="toolbar" aria-label="슬라이드 쇼 녹화" onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
        <span className="rec-dot" aria-hidden />
        <button type="button" onClick={onNext} title="다음 (→)">
          <ChevronRight size={16} />
        </button>
        <button type="button" onClick={togglePause} title={paused ? "녹화 계속" : "녹화 일시 중지"}>
          {paused ? <Play size={16} /> : <Pause size={16} />}
        </button>
        <span className="rh-slide" title="이 슬라이드 녹화 시간">
          {formatRecTime(slideMs)}
        </span>
        <button type="button" onClick={retrySlide} title="이 슬라이드 다시 녹화">
          <RotateCcw size={16} />
        </button>
        <span className="rh-total" title="총 녹화 시간">
          {formatRecTime(totalMs)}
        </span>
        <button
          type="button"
          className={withMic ? "is-on" : ""}
          onClick={() => useShowRecord.getState().setWithMic(!withMic)}
          title={withMic ? "마이크 끄기" : "마이크 켜기"}
        >
          {withMic ? <Mic size={15} /> : <MicOff size={15} />}
        </button>
        <button
          type="button"
          className={withCamera ? "is-on" : ""}
          onClick={() => useShowRecord.getState().setWithCamera(!withCamera)}
          title={withCamera ? "카메라 PIP 끄기" : "카메라 PIP 켜기"}
        >
          {withCamera ? <Video size={15} /> : <VideoOff size={15} />}
        </button>
        <button type="button" onClick={() => editor().endShow()} title="녹화 마치기 (Esc)">
          <X size={16} />
        </button>
      </div>
      {withCamera && (
        <div className="rec-pip" onClick={(e) => e.stopPropagation()}>
          <video ref={camVideoRef} muted playsInline />
        </div>
      )}
    </>
  );
}

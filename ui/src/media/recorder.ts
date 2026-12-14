import { create } from "zustand";
import { insertMediaFile } from "../editor/insert.ts";
import { editor } from "../editor/store.ts";

/**
 * 화면 녹화·오디오 녹음 (삽입 › 미디어). 브라우저 MediaRecorder 로 webm 을 만들어 현재 슬라이드에 넣는다.
 * - 화면: 고른 화면·창·탭 (+ 마이크를 쓸 수 있으면 함께)
 * - 오디오: 마이크
 * 녹화 중에는 캔버스 위에 막대(canvas/layers/recorder.tsx)가 떠서 시간과 중지·취소 단추를 보여 준다.
 */
export type RecordKind = "screen" | "audio";

interface RecState {
  kind: RecordKind | null;
  startedAt: number;
  paused: boolean;
}

export const useRecorder = create<RecState>(() => ({ kind: null, startedAt: 0, paused: false }));

let rec: MediaRecorder | null = null;
let streams: MediaStream[] = [];
let chunks: Blob[] = [];
let keep = true;
/** 멈춤 동안을 뺀 녹화 시간 계산용 */
let pausedAt = 0;

/** 녹음기가 쓸 수 있는 첫 형식 (없으면 기본) */
function pickMime(kind: RecordKind): string {
  const list = kind === "screen" ? ["video/webm;codecs=vp9,opus", "video/webm;codecs=vp8,opus", "video/webm"] : ["audio/webm;codecs=opus", "audio/webm"];
  return list.find((t) => typeof MediaRecorder !== "undefined" && MediaRecorder.isTypeSupported(t)) ?? "";
}

/** 파일 이름에 쓰는 날짜·시각 */
const stamp = () => {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
};

function stopStreams() {
  for (const s of streams) for (const t of s.getTracks()) t.stop();
  streams = [];
}

export async function startRecording(kind: RecordKind) {
  if (useRecorder.getState().kind) return;
  const md = navigator.mediaDevices;
  if (!md || typeof MediaRecorder === "undefined") {
    editor().setError("이 환경에서는 녹화를 쓸 수 없습니다");
    return;
  }
  try {
    let stream: MediaStream;
    if (kind === "screen") {
      const screen = await md.getDisplayMedia({ video: { frameRate: 30 }, audio: true });
      streams.push(screen);
      // 마이크도 쓸 수 있으면 함께 녹음 (거절해도 화면만 녹화)
      const mic = await md.getUserMedia({ audio: true }).catch(() => null);
      if (mic) streams.push(mic);
      stream = new MediaStream([...screen.getVideoTracks(), ...(mic?.getAudioTracks() ?? screen.getAudioTracks())]);
      // 브라우저의 "공유 중지"로 끝내도 저장한다
      screen.getVideoTracks()[0]?.addEventListener("ended", () => stopRecording(true));
    } else {
      stream = await md.getUserMedia({ audio: true });
      streams.push(stream);
    }
    const mimeType = pickMime(kind);
    rec = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
    chunks = [];
    keep = true;
    rec.ondataavailable = (e) => e.data.size && chunks.push(e.data);
    rec.onstop = () => void finish(kind);
    rec.start(1000);
    useRecorder.setState({ kind, startedAt: performance.now(), paused: false });
  } catch (e) {
    stopStreams();
    rec = null;
    // 사용자가 화면 고르기를 취소하면 NotAllowedError: 조용히 끝낸다
    if ((e as DOMException)?.name !== "NotAllowedError") editor().setError(`녹화를 시작하지 못했습니다: ${String(e)}`);
  }
}

/** 녹화 끝내기. save 가 false 면 버린다 */
export function stopRecording(save: boolean) {
  if (!rec || rec.state === "inactive") return;
  keep = save;
  rec.stop();
}

export function togglePause() {
  if (!rec) return;
  const s = useRecorder.getState();
  if (rec.state === "recording") {
    rec.pause();
    pausedAt = performance.now();
    useRecorder.setState({ paused: true });
  } else if (rec.state === "paused") {
    rec.resume();
    useRecorder.setState({ paused: false, startedAt: s.startedAt + (performance.now() - pausedAt) });
  }
}

async function finish(kind: RecordKind) {
  const type = (rec?.mimeType || (kind === "screen" ? "video/webm" : "audio/webm")).split(";")[0];
  rec = null;
  stopStreams();
  useRecorder.setState({ kind: null, paused: false });
  const data = chunks;
  chunks = [];
  if (!keep || !data.length) return;
  const name = `${kind === "screen" ? "화면 녹화" : "오디오 녹음"} ${stamp()}.webm`;
  await insertMediaFile(kind === "screen" ? "video" : "audio", new File(data, name, { type }));
}

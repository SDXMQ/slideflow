import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { Circle, Pause, Play, Square, X } from "lucide-react";
import { stopRecording, togglePause, useRecorder } from "../../media/recorder.ts";
import { fmtTime } from "../../editor/media.ts";
import type { CanvasLayerDef } from "../registry.ts";
import "../../media/media.css";

/** 녹화 중 막대: 경과 시간, 일시 중지, 중지(넣기), 취소. 화면 위쪽 가운데에 뜬다 */
function RecorderBar() {
  const { kind, startedAt, paused } = useRecorder();
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (!kind || paused) return;
    const t = window.setInterval(() => setNow(performance.now()), 250);
    return () => window.clearInterval(t);
  }, [kind, paused]);
  if (!kind) return null;
  return createPortal(
    <div className="rec-bar" role="status">
      <Circle size={12} className={`rec-dot${paused ? " is-paused" : ""}`} />
      <span>{kind === "screen" ? "화면 녹화" : "오디오 녹음"}</span>
      <b>{fmtTime(Math.max(0, now - startedAt)).slice(0, -3)}</b>
      <button type="button" className="icon-btn" title={paused ? "다시 시작" : "일시 중지"} onClick={togglePause}>
        {paused ? <Play size={14} /> : <Pause size={14} />}
      </button>
      <button type="button" className="ins-btn is-primary" title="녹화를 끝내고 슬라이드에 넣습니다" onClick={() => stopRecording(true)}>
        <Square size={12} /> 중지
      </button>
      <button type="button" className="icon-btn" title="녹화 버리기" onClick={() => stopRecording(false)}>
        <X size={14} />
      </button>
    </div>,
    document.body,
  );
}

const layer: CanvasLayerDef = { id: "recorder", order: 900, Component: RecorderBar };
export default layer;

import { useEffect, useRef, useState } from "react";
import { FileImage, FileText, FileVideo, Printer } from "lucide-react";
import { exportImages, exportPdf, parseSlideNumbers, type RasterExportResult, type SlideRange } from "../editor/exportRaster.ts";
import { printSlides, type PrintOptions } from "../editor/print.ts";
import { exportVideo, type VideoFormat } from "../editor/exportVideo.ts";
import { useEditor } from "../editor/store.ts";
import { useBackstage } from "./backstage.ts";

/**
 * 파일(백스테이지)의 인쇄 쪽과 그림·비디오 내보내기 카드 (PDF·PNG·JPG·MP4·WebM·GIF).
 * 슬라이드 범위 고르기는 둘이 같이 쓴다.
 */

type RangeKind = SlideRange["kind"];

function RangeField({ kind, text, onKind, onText }: { kind: RangeKind; text: string; onKind: (k: RangeKind) => void; onText: (t: string) => void }) {
  const count = useEditor((s) => s.doc?.slides.length ?? 0);
  const bad = kind === "custom" && !parseSlideNumbers(text, count)?.length;
  return (
    <>
      <label className="bs-field">
        슬라이드
        <select value={kind} onChange={(e) => onKind(e.target.value as RangeKind)}>
          <option value="all">모든 슬라이드</option>
          <option value="current">현재 슬라이드</option>
          <option value="custom">사용자 지정 범위</option>
        </select>
      </label>
      {kind === "custom" && (
        <label className="bs-field">
          번호
          <input
            className={`bs-range${bad ? " is-bad" : ""}`}
            value={text}
            placeholder="예: 1-3, 5"
            aria-invalid={bad}
            onChange={(e) => onText(e.target.value)}
          />
        </label>
      )}
    </>
  );
}

const toRange = (kind: RangeKind, text: string): SlideRange => (kind === "custom" ? { kind, text } : { kind });

function useRange() {
  const [kind, setKind] = useState<RangeKind>("all");
  const [text, setText] = useState("");
  return { kind, text, setKind, setText, range: toRange(kind, text) };
}

function HiddenCheck({ value, onChange }: { value: boolean; onChange: (v: boolean) => void }) {
  return (
    <label className="sh-check bs-check">
      <input type="checkbox" checked={value} onChange={(e) => onChange(e.target.checked)} />
      숨긴 슬라이드도 넣기
    </label>
  );
}

function Done({ result, busy }: { result: RasterExportResult | null; busy: string | null }) {
  if (busy) return <p className="bs-note">{busy}</p>;
  if (!result) return null;
  return (
    <p className="bs-note">
      내보냄: {result.path}
      {result.fontsMissing && <> (일부 웹 글꼴을 내려받지 못해 기본 글꼴로 그렸습니다)</>}
    </p>
  );
}

/** 내보내기 쪽에 붙는 PDF·그림 카드 */
export function RasterExportCards() {
  const pdfRange = useRange();
  const imgRange = useRange();
  const [pdfWidth, setPdfWidth] = useState("1920");
  const [pdfHidden, setPdfHidden] = useState(false);
  const [imgKind, setImgKind] = useState<"png" | "jpg">("png");
  const [imgWidth, setImgWidth] = useState("1920");
  const [imgHidden, setImgHidden] = useState(false);
  const [pdfDone, setPdfDone] = useState<RasterExportResult | null>(null);
  const [imgDone, setImgDone] = useState<RasterExportResult | null>(null);
  const [busy, setBusy] = useState<{ which: "pdf" | "img"; text: string } | null>(null);

  const progress = (which: "pdf" | "img") => (done: number, total: number) =>
    setBusy({ which, text: `슬라이드 처리 중 ${done}/${total}` });

  return (
    <>
      <div className="bs-card">
        <FileText size={32} strokeWidth={1.4} />
        <div>
          <h2>PDF</h2>
          <p>슬라이드마다 한 쪽씩, 화면에 보이는 배치와 글꼴 그대로 PDF 로 저장합니다. 글자는 그림으로 들어가서 고를 수 없습니다. 글자를 고를 수 있는 PDF 는 인쇄에서 "PDF로 저장"을 고르세요.</p>
          <RangeField kind={pdfRange.kind} text={pdfRange.text} onKind={pdfRange.setKind} onText={pdfRange.setText} />
          <label className="bs-field">
            화질
            <select value={pdfWidth} onChange={(e) => setPdfWidth(e.target.value)}>
              <option value="1280">작은 파일 (1280px)</option>
              <option value="1920">표준 (1920px)</option>
              <option value="3840">고화질 (3840px)</option>
            </select>
          </label>
          {pdfRange.kind === "all" && <HiddenCheck value={pdfHidden} onChange={setPdfHidden} />}
          <button
            type="button"
            className="bs-primary"
            disabled={busy !== null}
            onClick={async () => {
              setPdfDone(null);
              try {
                setPdfDone(await exportPdf(pdfRange.range, Number(pdfWidth), pdfHidden, progress("pdf")));
              } finally {
                setBusy(null);
              }
            }}
          >
            PDF로 내보내기
          </button>
          <Done result={pdfDone} busy={busy?.which === "pdf" ? busy.text : null} />
        </div>
      </div>
      <div className="bs-card">
        <FileImage size={32} strokeWidth={1.4} />
        <div>
          <h2>그림 (PNG·JPG)</h2>
          <p>슬라이드를 그림 파일로 저장합니다. 여러 장이면 고른 이름의 폴더에 슬라이드1, 슬라이드2… 로 저장합니다.</p>
          <label className="bs-field">
            형식
            <select value={imgKind} onChange={(e) => setImgKind(e.target.value as "png" | "jpg")}>
              <option value="png">PNG (선명, 파일 큼)</option>
              <option value="jpg">JPG (사진, 파일 작음)</option>
            </select>
          </label>
          <RangeField kind={imgRange.kind} text={imgRange.text} onKind={imgRange.setKind} onText={imgRange.setText} />
          <label className="bs-field">
            크기
            <select value={imgWidth} onChange={(e) => setImgWidth(e.target.value)}>
              <option value="1280">1280px</option>
              <option value="1920">1920px</option>
              <option value="3840">3840px (4K)</option>
            </select>
          </label>
          {imgRange.kind === "all" && <HiddenCheck value={imgHidden} onChange={setImgHidden} />}
          <button
            type="button"
            className="bs-primary"
            disabled={busy !== null}
            onClick={async () => {
              setImgDone(null);
              try {
                setImgDone(await exportImages(imgKind, imgRange.range, Number(imgWidth), imgHidden, progress("img")));
              } finally {
                setBusy(null);
              }
            }}
          >
            그림으로 내보내기
          </button>
          <Done result={imgDone} busy={busy?.which === "img" ? busy.text : null} />
        </div>
      </div>
      <VideoExportCard />
    </>
  );
}

/** 비디오·GIF 카드: 애니메이션과 전환을 저절로 넘기며 녹화한 것처럼 저장 */
function VideoExportCard() {
  const range = useRange();
  // 녹음/녹화 탭의 "비디오로·GIF로 내보내기" 로 왔으면 그 형식으로 이 카드부터 보인다
  const wanted = useBackstage((s) => s.video);
  const cardRef = useRef<HTMLDivElement>(null);
  const [format, setFormat] = useState<VideoFormat>(wanted ?? "mp4");
  useEffect(() => {
    if (wanted) cardRef.current?.scrollIntoView({ block: "center" });
  }, [wanted]);
  const [width, setWidth] = useState("1920");
  const [gifWidth, setGifWidth] = useState("960");
  const [fps, setFps] = useState("30");
  const [gifFps, setGifFps] = useState("15");
  const [seconds, setSeconds] = useState("5");
  const [hidden, setHidden] = useState(false);
  const [done, setDone] = useState<RasterExportResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const gif = format === "gif";
  const secs = Number(seconds);
  const badSecs = !(secs >= 0 && secs <= 600);
  return (
    <div ref={cardRef} className="bs-card">
      <FileVideo size={32} strokeWidth={1.4} />
      <div>
        <h2>비디오 (MP4·WebM·GIF)</h2>
        <p>
          애니메이션과 화면 전환을 저절로 넘기며 동영상으로 저장합니다. 클릭 단계는 앞 효과가 끝나고 1초 뒤에 넘어가고, 슬라이드에 "다음 시간 후"가 있으면 그 시간만큼
          머뭅니다. 소리와 슬라이드 속 비디오·웹 페이지·3D 는 들어가지 않습니다.
        </p>
        <label className="bs-field">
          형식
          <select value={format} onChange={(e) => setFormat(e.target.value as VideoFormat)}>
            <option value="mp4">MP4 (어디서나 재생)</option>
            <option value="webm">WebM (웹용)</option>
            <option value="gif">GIF 애니메이션 (소리 없음, 파일 큼)</option>
          </select>
        </label>
        <RangeField kind={range.kind} text={range.text} onKind={range.setKind} onText={range.setText} />
        <label className="bs-field">
          크기
          {gif ? (
            <select value={gifWidth} onChange={(e) => setGifWidth(e.target.value)}>
              <option value="480">480px</option>
              <option value="720">720px</option>
              <option value="960">960px</option>
            </select>
          ) : (
            <select value={width} onChange={(e) => setWidth(e.target.value)}>
              <option value="1280">HD (1280px)</option>
              <option value="1920">Full HD (1920px)</option>
              <option value="3840">4K (3840px)</option>
            </select>
          )}
        </label>
        <label className="bs-field">
          초당 프레임
          {gif ? (
            <select value={gifFps} onChange={(e) => setGifFps(e.target.value)}>
              <option value="10">10</option>
              <option value="15">15</option>
              <option value="25">25</option>
            </select>
          ) : (
            <select value={fps} onChange={(e) => setFps(e.target.value)}>
              <option value="24">24</option>
              <option value="30">30</option>
              <option value="60">60</option>
            </select>
          )}
        </label>
        <label className="bs-field">
          슬라이드마다 머무는 시간 (초)
          <input
            className={`bs-range${badSecs ? " is-bad" : ""}`}
            type="number"
            min={0}
            max={600}
            step={0.5}
            value={seconds}
            aria-invalid={badSecs}
            onChange={(e) => setSeconds(e.target.value)}
          />
        </label>
        {range.kind === "all" && <HiddenCheck value={hidden} onChange={setHidden} />}
        <button
          type="button"
          className="bs-primary"
          disabled={busy !== null || badSecs}
          onClick={async () => {
            setDone(null);
            setBusy("준비 중…");
            try {
              setDone(
                await exportVideo(
                  {
                    format,
                    width: Number(gif ? gifWidth : width),
                    fps: Number(gif ? gifFps : fps),
                    slideSeconds: secs,
                    range: range.range,
                    includeHidden: hidden,
                  },
                  setBusy,
                ),
              );
            } finally {
              setBusy(null);
            }
          }}
        >
          비디오 만들기
        </button>
        <Done result={done} busy={busy} />
      </div>
    </div>
  );
}

/** 파일 → 인쇄 쪽 */
export function PrintPage() {
  const range = useRange();
  const [perPage, setPerPage] = useState<PrintOptions["perPage"]>(1);
  const [color, setColor] = useState<PrintOptions["color"]>("color");
  const [frame, setFrame] = useState(false);
  const [hidden, setHidden] = useState(false);
  return (
    <>
      <h1>인쇄</h1>
      <div className="bs-card">
        <Printer size={32} strokeWidth={1.4} />
        <div>
          <p>프린터, 매수, 양면 같은 설정은 다음에 열리는 인쇄 대화 상자에서 고릅니다. 프린터로 "PDF로 저장"을 고르면 글자를 고를 수 있는 PDF 가 됩니다.</p>
          <RangeField kind={range.kind} text={range.text} onKind={range.setKind} onText={range.setText} />
          <label className="bs-field">
            인쇄 모양
            <select value={perPage} onChange={(e) => setPerPage(Number(e.target.value) as PrintOptions["perPage"])}>
              <option value={1}>전체 페이지 슬라이드</option>
              <option value={2}>유인물 (한 쪽에 2장)</option>
              <option value={3}>유인물 (한 쪽에 3장)</option>
              <option value={4}>유인물 (한 쪽에 4장)</option>
              <option value={6}>유인물 (한 쪽에 6장)</option>
              <option value={9}>유인물 (한 쪽에 9장)</option>
            </select>
          </label>
          <label className="bs-field">
            색
            <select value={color} onChange={(e) => setColor(e.target.value as PrintOptions["color"])}>
              <option value="color">컬러</option>
              <option value="gray">회색조</option>
            </select>
          </label>
          <label className="sh-check bs-check">
            <input type="checkbox" checked={frame} onChange={(e) => setFrame(e.target.checked)} />
            슬라이드 테두리
          </label>
          {range.kind === "all" && <HiddenCheck value={hidden} onChange={setHidden} />}
          <button
            type="button"
            className="bs-primary"
            onClick={() => void printSlides({ range: range.range, perPage, color, frame, includeHidden: hidden })}
          >
            인쇄
          </button>
        </div>
      </div>
    </>
  );
}

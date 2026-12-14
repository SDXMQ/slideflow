import { invoke } from "@tauri-apps/api/core";
import { api, hasBackend } from "../ipc.ts";
import { SlideFlow, stepLength } from "../slideshow/runtime.ts";
import { pickSlides, type SlideRange } from "./exportRaster.ts";
import { settle } from "./file.ts";
import { markupImage, rasterCss, stageSize } from "./raster.ts";
import { editor } from "./store.ts";
import { frameSchedule, planSlide } from "./videoPlan.ts";

/**
 * 비디오(MP4·WebM)·GIF 내보내기. 슬라이드를 화면 밖에 붙이고 런타임이 만드는 것과 같은 애니메이션·전환을
 * 멈춘 채로 시각만 옮겨 가며(Web Animations currentTime) 프레임마다 그림으로 그린다.
 * - 클릭 단계는 앞 단계가 끝나고 CLICK_GAP 뒤에 저절로 넘어간다. 슬라이드에 "다음 시간 후"가 있으면 그 시간만큼 머문다.
 * - 멈춘 구간은 한 프레임을 길게 넣어 빨리 끝나고 파일이 작다.
 * - 소리, 슬라이드 속 비디오·웹 페이지·3D, 트리거 애니메이션은 들어가지 않는다.
 * 인코딩은 WebCodecs (mediabunny, MPL-2.0) · GIF 는 gifenc (MIT).
 */

export type VideoFormat = "mp4" | "webm" | "gif";

export interface VideoOptions {
  format: VideoFormat;
  /** 결과 폭 (px). 높이는 슬라이드 비율대로 */
  width: number;
  fps: number;
  /** 마지막 애니메이션이 끝나고 슬라이드에 머무는 시간 (초) */
  slideSeconds: number;
  range: SlideRange;
  includeHidden: boolean;
}

export interface VideoResult {
  path: string;
  fontsMissing: boolean;
}

/** 클릭 단계 사이 간격 (ms) */
const CLICK_GAP = 1000;

/** 화면 밖 슬라이드에 쓰는 CSS: 현재·떠나는 슬라이드만 보이고 대기 중인 요소는 숨긴다 (런타임 CSS 그대로) */
const VIDEO_CSS = `.sf-video{position:relative;overflow:hidden;background:#fff}.sf-video-slide{position:absolute;inset:0}`;

// 런타임 buildSteps 항목 (slideflow-runtime.js 의 item)
interface RtDef {
  kind: "entrance" | "exit" | "emphasis" | string;
  keyframes: Keyframe[];
  hold?: boolean;
  parts?: () => { el: Element; keyframes: Keyframe[] }[];
}
interface RtItem {
  el: HTMLElement;
  def: RtDef;
  start: number;
  duration: number;
  iterations: number;
  easing: string;
  until: "click" | "end" | null;
  rewind?: boolean;
  after?: string;
}
interface RtStep {
  auto: boolean;
  items: RtItem[];
}
type RtSteps = RtStep[] & { triggers?: Record<string, RtStep> };
interface RtTransition {
  inKf: Keyframe[] | null;
  outKf: Keyframe[] | null;
  fromOnTop?: boolean;
  custom?: (from: Element, to: Element, timing: KeyframeAnimationOptions) => { anims: Animation[]; cleanup?: () => void } | null;
}
const rt = SlideFlow as unknown as {
  buildSteps(slide: Element): RtSteps;
  transitionKeyframes(kind: string, direction: string | null, backward: boolean): RtTransition;
  fitText(scope: ParentNode): void;
};

/** 시각 t0 에 시작해 바깥에서 currentTime 을 맞추는 애니메이션 */
interface Driven {
  anim: Animation;
  t0: number;
}

/** 프레임 하나를 받는 쪽 (비디오 인코더 또는 GIF) */
interface Sink {
  add(canvas: HTMLCanvasElement, t: number, dur: number): Promise<void>;
  finish(): Promise<Uint8Array>;
}

export async function exportVideo(opts: VideoOptions, onProgress?: (text: string) => void): Promise<VideoResult | null> {
  if (!hasBackend) return null;
  await settle();
  const picked = pickSlides(opts.range, opts.includeHidden);
  if (!picked.ids.length) {
    editor().setError("내보낼 슬라이드가 없습니다. 슬라이드 번호를 확인하세요.");
    return null;
  }
  if (opts.format !== "gif" && typeof VideoEncoder === "undefined") {
    editor().setError("이 환경에서는 비디오 인코더를 쓸 수 없습니다. GIF 로 내보내 보세요.");
    return null;
  }
  try {
    const pickedOk = await invoke<boolean>("pick_export_video", { kind: opts.format });
    if (!pickedOk) return null;
    onProgress?.("슬라이드 준비 중…");
    const htmls = await Promise.all(picked.ids.map((id) => api.renderSlide(id, true)));
    const { css, fontsMissing } = await rasterCss(htmls, VIDEO_CSS);
    const { w, h } = stageSize();
    // H.264 등은 짝수 크기만 받는다
    const outW = Math.max(2, Math.round(opts.width / 2) * 2);
    const outH = Math.max(2, Math.round((opts.width * h) / w / 2) * 2);
    const canvas = document.createElement("canvas");
    canvas.width = outW;
    canvas.height = outH;
    const ctx = canvas.getContext("2d", { willReadFrequently: opts.format === "gif" });
    if (!ctx) throw new Error("캔버스를 만들 수 없습니다");
    const sink = opts.format === "gif" ? await gifSink(outW, outH) : await videoSink(opts.format, canvas, opts.fps);
    const bytes = await renderFrames(htmls, css, { w, h, outW, outH }, opts, ctx, sink, onProgress);
    onProgress?.("파일 저장 중…");
    const path = await invoke<string>("export_video", bytes, {
      headers: { "x-sf-meta": encodeURIComponent(JSON.stringify({ sizes: [bytes.byteLength] })) },
    });
    return { path, fontsMissing };
  } catch (e) {
    editor().setError(`비디오 내보내기 실패: ${String(e)}`);
    return null;
  }
}

interface Size {
  w: number;
  h: number;
  outW: number;
  outH: number;
}

async function renderFrames(
  htmls: string[],
  css: string,
  size: Size,
  opts: VideoOptions,
  ctx: CanvasRenderingContext2D,
  sink: Sink,
  onProgress?: (text: string) => void,
): Promise<Uint8Array> {
  const { w, h, outW, outH } = size;
  // 화면 밖 무대: 런타임 CSS 가 레이아웃에 필요하므로 잠깐 문서에 붙인다
  const style = document.createElement("style");
  style.textContent = css;
  document.head.appendChild(style);
  const host = document.createElement("div");
  host.className = "sf-video";
  host.setAttribute("aria-hidden", "true");
  const offscreen = `position:fixed;left:-100000px;top:0;width:${w}px;height:${h}px;overflow:hidden;pointer-events:none`;
  host.style.cssText = offscreen;
  document.body.appendChild(host);

  let driven: Driven[] = [];
  let prev: HTMLElement | null = null;
  let offset = 0;
  try {
    for (let si = 0; si < htmls.length; si++) {
      const wrap = document.createElement("div");
      wrap.className = "sf-video-slide";
      wrap.innerHTML = htmls[si];
      host.appendChild(wrap);
      const slide = wrap.querySelector<HTMLElement>(".sf-slide");
      if (!slide) continue;
      slide.classList.add("sf-current");
      if (htmls[si].includes("data-autofit")) rt.fitText(wrap);

      const steps = rt.buildSteps(slide);
      const allSteps = [...steps, ...Object.values(steps.triggers ?? {})];
      // 대기 상태: 요소의 첫 애니메이션이 등장이면 숨겨 둔다 (런타임 resetSlide 와 같음)
      const seen = new Set<Element>();
      for (const st of allSteps)
        for (const it of st.items) {
          if (seen.has(it.el)) continue;
          seen.add(it.el);
          it.el.classList.toggle("sf-pending", it.def.kind === "entrance");
        }

      // 전환 (첫 슬라이드는 없음)
      const prevSlide = prev?.querySelector<HTMLElement>(".sf-slide") ?? null;
      const kind = slide.getAttribute("data-transition") || "none";
      const tDur = prevSlide && kind !== "none" ? Math.max(0, Number(slide.getAttribute("data-transition-duration") ?? 500) || 0) : 0;
      let cleanup: (() => void) | null = null;
      if (tDur > 0 && prevSlide) {
        const kf = rt.transitionKeyframes(kind, slide.getAttribute("data-transition-direction"), false);
        const timing: KeyframeAnimationOptions = { duration: tDur, easing: slide.getAttribute("data-transition-easing") || "cubic-bezier(.4,0,.2,1)", fill: "both" };
        prevSlide.classList.add("sf-leaving");
        slide.style.zIndex = "1";
        if (kf.fromOnTop) prevSlide.style.zIndex = "2";
        const anims: Animation[] = [];
        if (kf.inKf) anims.push(slide.animate(kf.inKf, timing));
        if (kf.outKf) anims.push(prevSlide.animate(kf.outKf, timing));
        const custom = kf.custom ? kf.custom(prevSlide, slide, timing) : null;
        if (custom) anims.push(...custom.anims);
        for (const a of anims) {
          a.pause();
          driven.push({ anim: a, t0: 0 });
        }
        cleanup = () => {
          for (const a of anims) a.cancel();
          custom?.cleanup?.();
          slide.style.zIndex = "";
        };
      } else if (prev) {
        prev.remove();
        prev = null;
      }

      // 시간표
      const advance = slide.getAttribute("data-advance-after");
      const hold = advance !== null && advance !== "" && Number.isFinite(Number(advance)) ? Number(advance) : opts.slideSeconds * 1000;
      const loopStep = steps.findIndex((st) => st.items.some((it) => it.until === "end"));
      const plan = planSlide(steps.map(stepLength), steps[0]?.auto ?? false, tDur, hold, CLICK_GAP, loopStep >= 0 ? loopStep : null);
      const frames = frameSchedule(plan.end, opts.fps, plan.active);

      // 단계 진행 상태
      let nextStep = 0;
      const ends: { at: number; fn: () => void }[] = [];
      let hideNext: Element[] = [];
      let clickLoops: Animation[] = [];
      let leaving = tDur > 0;
      const endTransition = () => {
        cleanup?.();
        prev?.remove();
        prev = null;
      };

      for (let fi = 0; fi < frames.length; fi++) {
        const { t, dur } = frames[fi];
        // 전환이 끝나면 앞 슬라이드를 치운다
        if (leaving && t >= tDur) {
          leaving = false;
          endTransition();
        }
        // 이 프레임 전에 시작하는 단계
        while (nextStep < steps.length && plan.stepsAt[nextStep] <= t) {
          const at = plan.stepsAt[nextStep];
          // 새 클릭 단계: '다음 클릭까지' 반복을 끝내고 '다음 클릭 시 숨기기' 요소를 숨긴다
          for (const a of clickLoops) a.effect?.updateTiming({ iterations: 1 });
          clickLoops = [];
          for (const el of hideNext) el.classList.add("sf-gone");
          hideNext = [];
          for (const it of steps[nextStep].items) {
            it.el.classList.remove("sf-pending", "sf-gone");
            const timing: KeyframeAnimationOptions = {
              duration: it.duration,
              delay: it.start,
              iterations: it.iterations,
              easing: it.easing,
              fill: it.def.kind === "emphasis" ? (it.def.hold ? "forwards" : "none") : "both",
            };
            const group = [it.el.animate(it.def.keyframes, timing), ...(it.def.parts?.() ?? []).map((pt) => pt.el.animate(pt.keyframes, timing))];
            for (const a of group) {
              a.pause();
              driven.push({ anim: a, t0: at });
              if (it.until === "click") clickLoops.push(a);
            }
            if (Number.isFinite(it.iterations)) {
              ends.push({
                at: at + it.start + it.duration * it.iterations,
                fn: () => {
                  if (it.rewind) {
                    for (const a of group) a.cancel();
                    if (it.def.kind === "entrance") it.el.classList.add("sf-pending");
                  } else if (it.def.kind === "exit" || it.after === "hide") it.el.classList.add("sf-gone");
                  else if (it.after === "hide-click") hideNext.push(it.el);
                },
              });
            }
          }
          nextStep++;
        }
        // 이 프레임 전에 끝나는 효과의 마무리
        for (let k = ends.length - 1; k >= 0; k--) {
          if (ends[k].at <= t) {
            ends[k].fn();
            ends.splice(k, 1);
          }
        }
        driven = driven.filter((d) => d.anim.playState !== "idle");
        for (const d of driven) d.anim.currentTime = Math.max(0, t - d.t0);

        const img = await markupImage(snapshot(host, w, h, offscreen), css, w, h, outW, outH);
        ctx.fillStyle = "#fff";
        ctx.fillRect(0, 0, outW, outH);
        ctx.drawImage(img, 0, 0, outW, outH);
        await sink.add(ctx.canvas, (offset + t) / 1000, dur / 1000);
        onProgress?.(`슬라이드 ${si + 1}/${htmls.length} 그리는 중 (${fi + 1}/${frames.length})`);
      }
      if (leaving) endTransition();
      offset += plan.end;
      // 다음 슬라이드 전환에 쓰도록 남겨 두고, 지난 효과는 그 자리에 멈춰 둔다
      prev = wrap;
      driven = [];
    }
    onProgress?.("인코딩 마무리 중…");
    return await sink.finish();
  } finally {
    host.remove();
    style.remove();
  }
}

const META_KEYS = new Set(["offset", "computedOffset", "easing", "composite"]);
const kebab = (p: string) => (p === "cssFloat" ? "float" : p.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase()));

/**
 * 지금 모습을 XHTML 로. 직렬화에는 애니메이션 값이 안 들어가므로, 움직이는 속성의 계산값을
 * 잠깐 인라인 스타일로 적고 직렬화한 뒤 되돌린다 (애니메이션이 인라인보다 앞서 보이는 모습은 같다).
 */
function snapshot(host: HTMLElement, w: number, h: number, offscreen: string): string {
  const saved = new Map<Element, string | null>();
  for (const a of host.getAnimations({ subtree: true })) {
    const eff = a.effect as KeyframeEffect | null;
    const el = eff?.target as HTMLElement | SVGElement | null;
    if (!eff || !el || eff.pseudoElement) continue;
    const props = new Set<string>();
    for (const k of eff.getKeyframes()) for (const p of Object.keys(k)) if (!META_KEYS.has(p)) props.add(kebab(p));
    if (!props.size) continue;
    if (!saved.has(el)) saved.set(el, el.getAttribute("style"));
    const cs = getComputedStyle(el);
    const vals = [...props].map((p) => [p, cs.getPropertyValue(p)] as const);
    for (const [p, v] of vals) if (v) el.style.setProperty(p, v);
  }
  host.style.cssText = `position:relative;width:${w}px;height:${h}px;overflow:hidden`;
  try {
    return new XMLSerializer().serializeToString(host);
  } finally {
    host.style.cssText = offscreen;
    for (const [el, s] of saved) {
      if (s === null) el.removeAttribute("style");
      else el.setAttribute("style", s);
    }
  }
}

async function videoSink(format: "mp4" | "webm", canvas: HTMLCanvasElement, fps: number): Promise<Sink> {
  const mb = await import("mediabunny");
  const outFormat = format === "mp4" ? new mb.Mp4OutputFormat() : new mb.WebMOutputFormat();
  const prefer: ("avc" | "vp9" | "vp8" | "av1" | "hevc")[] = format === "mp4" ? ["avc", "hevc", "vp9", "av1"] : ["vp9", "vp8", "av1"];
  const supported = outFormat.getSupportedVideoCodecs();
  const codec = await mb.getFirstEncodableVideoCodec(
    prefer.filter((c) => supported.includes(c)),
    { width: canvas.width, height: canvas.height },
  );
  if (!codec) throw new Error(`이 PC 에서 ${format.toUpperCase()} 비디오를 만들 수 없습니다`);
  const target = new mb.BufferTarget();
  const output = new mb.Output({ format: outFormat, target });
  const source = new mb.CanvasSource(canvas, { codec, bitrate: mb.QUALITY_HIGH });
  output.addVideoTrack(source, { frameRate: fps });
  await output.start();
  return {
    add: (_c, t, dur) => source.add(t, dur),
    async finish() {
      await output.finalize();
      if (!target.buffer) throw new Error("인코딩 결과가 없습니다");
      return new Uint8Array(target.buffer);
    },
  };
}

async function gifSink(width: number, height: number): Promise<Sink> {
  const { GIFEncoder, applyPalette, quantize } = await import("gifenc");
  const gif = GIFEncoder();
  return {
    async add(canvas, _t, dur) {
      const data = canvas.getContext("2d")!.getImageData(0, 0, width, height).data;
      const palette = quantize(data, 256);
      gif.writeFrame(applyPalette(data, palette), width, height, { palette, delay: Math.max(20, Math.round(dur)) });
      // 큰 GIF 는 오래 걸리니 화면이 멈추지 않게 한 번씩 쉰다
      await new Promise((r) => setTimeout(r, 0));
    },
    async finish() {
      gif.finish();
      return gif.bytes();
    },
  };
}

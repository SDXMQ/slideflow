import { invoke } from "@tauri-apps/api/core";
import { api, hasBackend } from "../ipc.ts";
import type { Id } from "../model.ts";
import { SlideFlow } from "../slideshow/runtime.ts";
import { STAGE_HEIGHT, STAGE_WIDTH } from "../stage/constants.ts";
import { scopeStylesheet } from "./web.ts";
import { editor } from "./store.ts";

/**
 * 슬라이드를 그림으로 (PDF·PNG·JPG 내보내기). 코어가 만든 슬라이드 HTML 을 SVG foreignObject 에 넣어
 * 웹뷰가 화면과 같은 렌더러로 그리게 한 뒤 캔버스로 옮긴다.
 * - 그림은 이미 data: URI 라 그대로 들어간다.
 * - SVG 그림 안에서는 바깥 글꼴을 못 쓰므로, 문서에 실린 웹 글꼴과 가져온 글꼴 파일을 data: URI 로 넣는다.
 *   웹 글꼴은 슬라이드에 쓰인 글자가 들어 있는 조각(unicode-range)만 받는다. PC 글꼴은 이름으로 그대로 보인다.
 * - 비디오·웹 페이지·3D 같은 움직이는 개체는 그려지지 않을 수 있다.
 */

/** 에디터 캔버스와 같게: 발표 상태와 상관없이 모든 요소를 보인다 (styles.css 의 .slide-render 규칙) */
const EDITOR_CSS = `
.slide-render{position:relative;width:100%;height:100%;overflow:hidden}
.slide-render .sf-slide{visibility:visible!important;opacity:1!important;transform:none!important}
.slide-render .sf-el.sf-pending,.slide-render .sf-el.sf-gone{visibility:visible}
`;

export interface RasterOptions {
  /** 결과 그림 폭 (px). 높이는 슬라이드 비율대로 */
  width: number;
  type: "image/png" | "image/jpeg";
  /** JPEG 품질 0~1 */
  quality?: number;
}

export interface RasterResult {
  blobs: Blob[];
  /** 내려받지 못해 기본 글꼴로 그린 웹 글꼴이 있었는지 */
  fontsMissing: boolean;
}

/** 문서 크기 (px) */
export function stageSize(): { w: number; h: number } {
  const size = editor().doc?.meta.size;
  return { w: size?.width || STAGE_WIDTH, h: size?.height || STAGE_HEIGHT };
}

/** 슬라이드들을 차례로 그림으로. onProgress(끝낸 수, 전체) */
export async function renderSlideImages(ids: Id[], opts: RasterOptions, onProgress?: (done: number, total: number) => void): Promise<RasterResult> {
  const st = editor();
  const { w, h } = stageSize();
  // SVG foreignObject 안에서는 커스텀 프로토콜 URL 이 로드되지 않으므로 data URI 로 인라인된 마크업을 쓴다
  const htmls = hasBackend
    ? await Promise.all(ids.map((id) => api.renderSlide(id, true)))
    : ids.map((id) => st.slideHtml[id] ?? "");
  const { css, fontsMissing } = await rasterCss(htmls, EDITOR_CSS);
  const blobs: Blob[] = [];
  onProgress?.(0, ids.length);
  for (let i = 0; i < htmls.length; i++) {
    blobs.push(await renderOne(htmls[i], css, w, h, opts));
    onProgress?.(i + 1, ids.length);
  }
  return { blobs, fontsMissing };
}

/** 그림 안에 넣을 CSS: 런타임 CSS + extra + 문서 스타일시트 + 글꼴 (htmls 에 쓰인 글자의 웹 글꼴만) */
export async function rasterCss(htmls: string[], extra: string): Promise<{ css: string; fontsMissing: boolean }> {
  const st = editor();
  const fonts = await fontCss(htmls);
  const css = [st.runtimeCss, extra, st.doc?.stylesheet?.trim() ? scopeStylesheet(st.doc.stylesheet) : "", fonts.css].join("\n");
  return { css, fontsMissing: fonts.missing };
}

/** 직렬화한 XHTML 조각(스테이지 w×h)을 outW×outH 그림으로 읽는다 */
export async function markupImage(markup: string, css: string, w: number, h: number, outW: number, outH: number): Promise<HTMLImageElement> {
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${outW}" height="${outH}" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none">` +
    `<foreignObject x="0" y="0" width="${w}" height="${h}">` +
    `<div xmlns="http://www.w3.org/1999/xhtml" style="width:${w}px;height:${h}px;margin:0">` +
    `<style><![CDATA[${css.replace(/]]>/g, "]] >")}]]></style>${markup}</div></foreignObject></svg>`;
  const img = new Image();
  img.decoding = "sync";
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  await img.decode();
  return img;
}

async function renderOne(html: string, css: string, w: number, h: number, opts: RasterOptions): Promise<Blob> {
  // 화면 밖에 한 번 붙여서 자동 맞춤(글자 줄이기)을 계산한 뒤 그 결과를 XHTML 로 옮긴다
  const host = document.createElement("div");
  host.className = "slide-render";
  host.setAttribute("aria-hidden", "true");
  host.style.cssText = `position:fixed;left:-100000px;top:0;width:${w}px;height:${h}px;overflow:hidden;pointer-events:none`;
  host.innerHTML = html;
  document.body.appendChild(host);
  let markup: string;
  try {
    if (html.includes("data-autofit")) SlideFlow.fitText(host);
    host.style.cssText = `position:relative;width:${w}px;height:${h}px;overflow:hidden`;
    markup = new XMLSerializer().serializeToString(host);
  } finally {
    host.remove();
  }

  const scale = opts.width / w;
  const outW = Math.max(1, Math.round(w * scale));
  const outH = Math.max(1, Math.round(h * scale));
  const img = await markupImage(markup, css, w, h, outW, outH);

  const canvas = document.createElement("canvas");
  canvas.width = outW;
  canvas.height = outH;
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("캔버스를 만들 수 없습니다");
  // JPEG 는 투명이 없으니 흰 바탕 (PNG 도 슬라이드 배경이 없으면 흰색이 자연스럽다)
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, outW, outH);
  ctx.drawImage(img, 0, 0, outW, outH);
  return new Promise((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("그림을 만들 수 없습니다"))), opts.type, opts.quality),
  );
}

// ---------- 글꼴 ----------

/** 같은 내보내기를 여러 번 할 때 다시 받지 않도록 (URL → data: URI 또는 CSS 본문) */
const fetched = new Map<string, Promise<string>>();

function fetchOnce(url: string, as: "text" | "data"): Promise<string> {
  const key = `${as}|${url}`;
  let p = fetched.get(key);
  if (!p) {
    p = fetch(url).then(async (r) => {
      if (!r.ok) throw new Error(`${r.status}`);
      return as === "text" ? r.text() : blobToDataUri(await r.blob());
    });
    p.catch(() => fetched.delete(key));
    fetched.set(key, p);
  }
  return p;
}

function blobToDataUri(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(b);
  });
}

/** 슬라이드에 쓰인 글자 (코드 포인트) */
function usedChars(htmls: string[]): Set<number> {
  const set = new Set<number>();
  const parser = new DOMParser();
  for (const html of htmls) {
    const text = parser.parseFromString(html, "text/html").body.textContent ?? "";
    for (const ch of text) set.add(ch.codePointAt(0)!);
  }
  return set;
}

/** "U+AC00-D7A3, U+4??" → 범위 목록 */
function parseRanges(s: string): [number, number][] {
  return s
    .split(",")
    .map((part) => part.trim().replace(/^u\+/i, ""))
    .filter(Boolean)
    .map((r): [number, number] => {
      if (r.includes("?")) return [parseInt(r.replace(/\?/g, "0"), 16), parseInt(r.replace(/\?/g, "F"), 16)];
      const [a, b] = r.split("-");
      return [parseInt(a, 16), parseInt(b ?? a, 16)];
    })
    .filter(([a, b]) => !Number.isNaN(a) && !Number.isNaN(b));
}

function touches(ranges: [number, number][], chars: Set<number>): boolean {
  for (const c of chars) for (const [a, b] of ranges) if (c >= a && c <= b) return true;
  return false;
}

/** 지금 화면에 실린 웹 글꼴 CSS 링크 (테마·문서 글꼴이 같은 방식으로 붙인다) */
function webFontLinks(): string[] {
  return [...document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')]
    .map((l) => l.href)
    .filter((href) => /^https:\/\/(fonts\.googleapis\.com|cdn\.jsdelivr\.net)\//.test(href));
}

async function webFontCss(href: string, chars: Set<number>): Promise<string> {
  const css = await fetchOnce(href, "text");
  const faces = css.match(/@font-face\s*{[^}]*}/g) ?? [];
  const out: string[] = [];
  for (const face of faces) {
    const range = /unicode-range\s*:\s*([^;}]+)/i.exec(face);
    if (range && !touches(parseRanges(range[1]), chars)) continue;
    const urls = [...face.matchAll(/url\(\s*(['"]?)([^'")]+)\1\s*\)/g)];
    let next = face;
    for (const m of urls) {
      if (m[2].startsWith("data:")) continue;
      const abs = new URL(m[2], href).href;
      next = next.replace(m[0], `url("${await fetchOnce(abs, "data")}")`);
    }
    out.push(next);
  }
  return out.join("\n");
}

function fontMime(bytes: Uint8Array): string {
  const tag = String.fromCharCode(...bytes.slice(0, 4));
  if (tag === "wOF2") return "font/woff2";
  if (tag === "wOFF") return "font/woff";
  if (tag === "OTTO") return "font/otf";
  return "font/ttf";
}

/** 가져온 글꼴 파일 (문서 에셋) */
async function fileFontCss(): Promise<string> {
  if (!hasBackend) return "";
  const out: string[] = [];
  for (const f of editor().doc?.fonts ?? []) {
    if (f.source !== "file") continue;
    for (const file of f.files ?? []) {
      try {
        const bytes = new Uint8Array(await invoke<ArrayBuffer>("get_asset", { assetId: file.assetId }));
        const uri = await blobToDataUri(new Blob([bytes], { type: fontMime(bytes) }));
        out.push(
          `@font-face{font-family:${JSON.stringify(f.family)};src:url("${uri}");font-weight:${file.weight};font-style:${file.italic ? "italic" : "normal"}}`,
        );
      } catch {
        // 못 읽은 파일은 건너뛴다 (PC 에 같은 글꼴이 있으면 그것으로 보인다)
      }
    }
  }
  return out.join("\n");
}

async function fontCss(htmls: string[]): Promise<{ css: string; missing: boolean }> {
  const chars = usedChars(htmls);
  let missing = false;
  const parts = await Promise.all([
    fileFontCss(),
    ...webFontLinks().map((href) =>
      webFontCss(href, chars).catch(() => {
        missing = true;
        return "";
      }),
    ),
  ]);
  return { css: parts.join("\n"), missing };
}

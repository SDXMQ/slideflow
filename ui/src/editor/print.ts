import { invoke } from "@tauri-apps/api/core";
import { hasBackend } from "../ipc.ts";
import { useHandoutPrefs } from "../shell/NotesHandoutViews.tsx";
import { SlideFlow } from "../slideshow/runtime.ts";
import { settle } from "./file.ts";
import { pickSlides, type SlideRange } from "./exportRaster.ts";
import { stageSize } from "./raster.ts";
import { editor } from "./store.ts";
import { scopeStylesheet } from "./web.ts";

/**
 * 인쇄: 슬라이드를 인쇄 전용 영역(#sf-print-root)에 쪽마다 놓고 OS 인쇄 대화 상자를 연다.
 * 화면에서는 이 영역이 보이지 않고, 인쇄할 때는 이 영역만 보인다 (styles.css 의 @media print).
 * 글자는 그림이 아니라 글자로 찍히므로 대화 상자에서 "PDF로 저장"을 고르면 글자를 고를 수 있는 PDF 가 된다.
 */

export interface PrintOptions {
  range: SlideRange;
  /** 한 쪽에 넣을 슬라이드 수. 1 이면 슬라이드 크기 쪽, 그 밖은 A4 세로 유인물 */
  perPage: 1 | 2 | 3 | 4 | 6 | 9;
  color: "color" | "gray";
  /** 슬라이드 둘레에 얇은 테두리 */
  frame: boolean;
  includeHidden: boolean;
}

const ROOT_ID = "sf-print-root";
const PX_PER_IN = 96;
/** A4 세로 (mm), 여백 12mm */
const A4 = { w: 210, h: 297, margin: 12 };
const mm = (v: number) => (v / 25.4) * PX_PER_IN;

/** 한 쪽의 열·행 (유인물 인쇄 배치) */
function grid(perPage: number): { cols: number; rows: number } {
  switch (perPage) {
    case 2:
      return { cols: 1, rows: 2 };
    case 3:
      return { cols: 1, rows: 3 };
    case 4:
      return { cols: 2, rows: 2 };
    case 6:
      return { cols: 2, rows: 3 };
    case 9:
      return { cols: 3, rows: 3 };
    default:
      return { cols: 1, rows: 1 };
  }
}

function cleanup() {
  document.getElementById(ROOT_ID)?.remove();
}

/** 인쇄할 슬라이드가 없으면 false */
export async function printSlides(opts: PrintOptions): Promise<boolean> {
  await settle();
  const st = editor();
  const picked = pickSlides(opts.range, opts.includeHidden);
  if (!picked.ids.length) {
    st.setError("인쇄할 슬라이드가 없습니다. 슬라이드 번호를 확인하세요.");
    return false;
  }
  cleanup();
  const prefs = useHandoutPrefs.getState();
  const { w, h } = stageSize();
  const handout = opts.perPage > 1;
  const { cols, rows } = grid(opts.perPage);
  // 쪽 크기 (CSS px). 슬라이드 한 장이면 높이 7.5 인치에 슬라이드 비율 (PDF 내보내기와 같은 크기)
  const land = handout && prefs.orientation === "landscape";
  const pageW = handout ? mm(land ? A4.h : A4.w) : 7.5 * PX_PER_IN * (w / h);
  const pageH = handout ? mm(land ? A4.w : A4.h) : 7.5 * PX_PER_IN;
  const pad = handout ? mm(A4.margin) : 0;
  const gap = handout ? mm(6) : 0;
  const hfExtra = handout ? 44 : 0;
  const slotW = (pageW - pad * 2 - gap * (cols - 1)) / cols;
  const slotH = (pageH - pad * 2 - hfExtra - gap * (rows - 1)) / rows;
  const scale = Math.min(slotW / w, slotH / h);

  const root = document.createElement("div");
  root.id = ROOT_ID;
  root.setAttribute("aria-hidden", "true");
  const style = document.createElement("style");
  style.textContent = [
    st.runtimeCss,
    st.doc?.stylesheet?.trim() ? scopeStylesheet(st.doc.stylesheet) : "",
    `@page{size:${pageW / PX_PER_IN}in ${pageH / PX_PER_IN}in;margin:0}`,
    `#${ROOT_ID} .sfp-page{position:relative;width:${pageW}px;height:${pageH}px;padding:${pad + (handout ? 20 : 0)}px ${pad}px;gap:${gap}px;` +
      `grid-template-columns:repeat(${cols},${slotW}px);grid-template-rows:repeat(${rows},${slotH}px)}`,
    `#${ROOT_ID} .sfp-hf{position:absolute;left:${pad}px;right:${pad}px;display:flex;justify-content:space-between;font-size:11px;color:#6b7280}`,
    `#${ROOT_ID} .sfp-hf-top{top:${pad / 2}px}`,
    `#${ROOT_ID} .sfp-hf-bot{bottom:${pad / 2}px}`,
    `#${ROOT_ID} .sfp-slide{width:${w * scale}px;height:${h * scale}px}`,
    `#${ROOT_ID} .sfp-slide>.slide-render{width:${w}px;height:${h}px;transform:scale(${scale})}`,
  ].join("\n");
  root.appendChild(style);
  if (opts.color === "gray") root.classList.add("is-gray");
  if (opts.frame) root.classList.add("is-framed");

  const today = new Date().toLocaleDateString("ko-KR");
  for (let i = 0, pno = 1; i < picked.ids.length; i += opts.perPage, pno++) {
    const page = document.createElement("section");
    page.className = "sfp-page";
    if (handout && (prefs.showHeader || prefs.showDate)) {
      const hf = document.createElement("div");
      hf.className = "sfp-hf sfp-hf-top";
      const left = document.createElement("span");
      left.textContent = prefs.showHeader ? prefs.headerText || st.doc?.meta.title || "" : "";
      const right = document.createElement("span");
      right.textContent = prefs.showDate ? today : "";
      hf.append(left, right);
      page.appendChild(hf);
    }
    for (const id of picked.ids.slice(i, i + opts.perPage)) {
      const slot = document.createElement("div");
      slot.className = "sfp-slot";
      const box = document.createElement("div");
      box.className = "sfp-slide";
      const render = document.createElement("div");
      render.className = "slide-render";
      render.innerHTML = st.slideHtml[id] ?? "";
      box.appendChild(render);
      slot.appendChild(box);
      page.appendChild(slot);
    }
    if (handout && (prefs.showFooter || prefs.showPageNumber)) {
      const hf = document.createElement("div");
      hf.className = "sfp-hf sfp-hf-bot";
      const left = document.createElement("span");
      left.textContent = prefs.showFooter ? prefs.footerText : "";
      const right = document.createElement("span");
      right.textContent = prefs.showPageNumber ? String(pno) : "";
      hf.append(left, right);
      page.appendChild(hf);
    }
    root.appendChild(page);
  }
  document.body.appendChild(root);
  // 넘치는 글자 줄이기는 배치가 끝난 뒤에 계산한다 (인쇄 영역은 화면에서 숨겨져 있어 잠깐 보이게)
  if (root.innerHTML.includes("data-autofit")) {
    root.classList.add("is-measuring");
    SlideFlow.fitText(root);
    root.classList.remove("is-measuring");
  }

  window.addEventListener("afterprint", cleanup, { once: true });
  try {
    if (hasBackend) await invoke("print_page");
    else window.print();
  } catch (e) {
    cleanup();
    st.setError(`인쇄를 시작할 수 없습니다: ${e}`);
    return false;
  }
  return true;
}

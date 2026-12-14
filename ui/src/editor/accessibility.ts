import type { Background, Color, Element, Id, Presentation, Slide } from "../model.ts";

/**
 * 접근성 검사 (검토 탭 → 접근성 창, WCAG 2.1 AA + HTML 시맨틱 기준).
 * - 문서: 제목(2.4.2), 문서 언어(3.1.1)
 * - 이미지·아이콘·차트: 대체 텍스트 누락·파일명 alt(1.1.1), 차트 제목(1.1.1)
 * - 구조·읽기 순서: 표 머리글(1.3.1), 슬라이드 제목·시맨틱 <h1> 개체 틀·중복 제목(1.3.1/2.4.2), 읽기 순서(1.3.2)
 * - 시각·가독성: 텍스트·표·다이어그램 색 대비(1.4.3), 본문 크기(1.4.4)
 * - 탐색·조작: 모호/URL 링크 텍스트(2.4.4), 비텍스트 인터랙션 이름(2.1.1/4.1.2)
 */

export type IssueKind =
  | "docTitle"
  | "docLang"
  | "altText"
  | "tableHeader"
  | "noTitle"
  | "semanticHeading"
  | "dupTitle"
  | "readingOrder"
  | "contrast"
  | "linkText"
  | "interactiveLabel"
  | "smallText"
  | "chartTitle";

export type Severity = "error" | "warning";

export interface Issue {
  kind: IssueKind;
  severity: Severity;
  rule: string;
  slideId: Id;
  slideIndex: number;
  elementId?: Id;
  /** 개체 이름 (예: "그림 2", "제목") */
  label: string;
  /** 사람이 읽을 설명 */
  detail: string;
  /** 대비 부족 시 권장 글자색 */
  suggestedColor?: string;
}

export const ISSUE_TITLES: Record<IssueKind, string> = {
  docTitle: "문서 제목 누락",
  docLang: "문서 언어 미지정",
  altText: "대체 텍스트 없음",
  tableHeader: "표 머리글 없음",
  noTitle: "슬라이드 제목 없음",
  semanticHeading: "시맨틱 제목(<h1>) 개체 틀 아님",
  dupTitle: "슬라이드 제목 중복",
  readingOrder: "읽기 순서 확인",
  contrast: "텍스트 대비가 낮음",
  linkText: "모호하거나 주소 그대로인 링크",
  interactiveLabel: "대화형 개체 설명 없음",
  smallText: "글자 크기가 너무 작음",
  chartTitle: "차트 제목 없음",
};

export const ISSUE_HELP: Record<IssueKind, string> = {
  docTitle: "내보낸 HTML <title>과 덱 설명으로 쓰이므로 의미 있는 문서 제목을 지정해 주세요.",
  docLang: "내보낸 HTML <html lang> 속성이 화면 읽기 프로그램의 음성 엔진 언어를 결정합니다.",
  altText: "화면 읽기 프로그램이 그림을 설명할 수 있도록 파일 이름이 아닌 내용 설명을 적거나 장식용으로 표시하세요.",
  tableHeader: "첫 행을 머리글로 지정하면 내보낸 HTML 에서 <thead>와 <th scope=\"col\">로 출력됩니다.",
  noTitle: "제목 개체 틀에 제목을 넣으면 슬라이드를 찾고 구분하기 쉬워집니다.",
  semanticHeading: "일반 텍스트 상자는 내보낸 HTML 에서 <p>로 출력됩니다. 제목 개체 틀을 쓰면 <h1>으로 구조화됩니다.",
  dupTitle: "슬라이드마다 다른 제목을 쓰면 목록에서 슬라이드를 구분할 수 있습니다.",
  readingOrder: "제목이 가장 먼저 읽히도록 순서를 바꾸면 슬라이드 내용을 이해하기 쉽습니다.",
  contrast: "글자와 배경의 밝기 차이를 키우면 시력이 낮은 사람도 읽기 쉽습니다 (일반 4.5:1, 큰 글자 3:1).",
  linkText: "주소나 '여기/클릭' 대신 링크 목적을 설명하는 구체적인 문구를 사용해 주세요.",
  interactiveLabel: "클릭 동작이 있는 도형·그림·아이콘은 화면 읽기 프로그램이 역할을 읽을 수 있도록 설명을 넣어 주세요.",
  smallText: "본문 글자는 1920px 스테이지 기준 최소 14px 이상을 권장합니다.",
  chartTitle: "차트에 제목을 넣으면 SVG 의 접근 가능한 이름(aria-label)으로도 함께 제공됩니다.",
};

const DEFAULT_TEXT_SIZE = 24;
const NAMED_COLORS: Record<string, RGBA> = {
  black: [0, 0, 0, 1],
  white: [255, 255, 255, 1],
  red: [255, 0, 0, 1],
  green: [0, 128, 0, 1],
  blue: [0, 0, 255, 1],
  yellow: [255, 255, 0, 1],
  orange: [255, 165, 0, 1],
  purple: [128, 0, 128, 1],
  pink: [255, 192, 203, 1],
  gray: [128, 128, 128, 1],
  grey: [128, 128, 128, 1],
  silver: [192, 192, 192, 1],
  navy: [0, 0, 128, 1],
  teal: [0, 128, 128, 1],
  cyan: [0, 255, 255, 1],
  aqua: [0, 255, 255, 1],
  lime: [0, 255, 0, 1],
  maroon: [128, 0, 0, 1],
  olive: [128, 128, 0, 1],
  fuchsia: [255, 0, 255, 1],
  magenta: [255, 0, 255, 1],
  indigo: [75, 0, 130, 1],
  coral: [255, 127, 80, 1],
  slate: [112, 128, 144, 1],
  rebeccapurple: [102, 51, 153, 1],
};

// ---------- 색 ----------

type RGBA = [number, number, number, number];

function resolveToken(c: string, doc: Presentation | null | undefined, visited = new Set<string>()): string {
  const m = /^var\(\s*(--[a-zA-Z0-9_-]+)\s*(?:,[^)]+)?\)$/.exec(c.trim());
  if (!m || !doc?.tokens?.length) return c;
  const rawName = m[1].slice(2);
  if (visited.has(rawName)) return c;
  visited.add(rawName);
  const tok = doc.tokens.find((t) => t.kind === "color" && (t.name === rawName || `--${t.name}` === m[1]));
  return tok ? resolveToken(tok.value, doc, visited) : c;
}

function hslToRgb(h: number, s: number, l: number): [number, number, number] {
  const hue = ((h % 360) + 360) % 360;
  const sat = Math.max(0, Math.min(1, s));
  const lig = Math.max(0, Math.min(1, l));
  const c = (1 - Math.abs(2 * lig - 1)) * sat;
  const x = c * (1 - Math.abs(((hue / 60) % 2) - 1));
  const m = lig - c / 2;
  const [r1, g1, b1] =
    hue < 60 ? [c, x, 0] : hue < 120 ? [x, c, 0] : hue < 180 ? [0, c, x] : hue < 240 ? [0, x, c] : hue < 300 ? [x, 0, c] : [c, 0, x];
  return [(r1 + m) * 255, (g1 + m) * 255, (b1 + m) * 255];
}

/** #rgb/#rgba/#rrggbb/#rrggbbaa, rgb()/rgba(), hsl()/hsla(), 디자인 토큰, CSS 이름 색 해석 */
export function parseColor(c: Color | null | undefined, doc?: Presentation | null): RGBA | null {
  if (!c) return null;
  const resolved = resolveToken(c, doc);
  const s = resolved.trim().toLowerCase();
  if (s === "transparent") return [0, 0, 0, 0];
  if (NAMED_COLORS[s]) return NAMED_COLORS[s];

  let m = /^#([0-9a-f]{3,8})$/.exec(s);
  if (m) {
    let h = m[1];
    if (h.length === 3 || h.length === 4) h = [...h].map((x) => x + x).join("");
    if (h.length !== 6 && h.length !== 8) return null;
    const n = (i: number) => parseInt(h.slice(i, i + 2), 16);
    return [n(0), n(2), n(4), h.length === 8 ? n(6) / 255 : 1];
  }
  m = /^rgba?\(([^)]+)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const ch = (v: string) => (v.endsWith("%") ? (parseFloat(v) * 255) / 100 : parseFloat(v));
    const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
    const out: RGBA = [ch(p[0]), ch(p[1]), ch(p[2]), a];
    return out.every(Number.isFinite) ? out : null;
  }
  m = /^hsla?\(([^)]+)\)$/.exec(s);
  if (m) {
    const p = m[1].split(/[\s,/]+/).filter(Boolean);
    if (p.length < 3) return null;
    const rawH = p[0];
    const h = rawH.endsWith("turn")
      ? parseFloat(rawH) * 360
      : rawH.endsWith("rad")
        ? (parseFloat(rawH) * 180) / Math.PI
        : parseFloat(rawH);
    const sat = parseFloat(p[1]) / 100;
    const lig = parseFloat(p[2]) / 100;
    const a = p[3] === undefined ? 1 : p[3].endsWith("%") ? parseFloat(p[3]) / 100 : parseFloat(p[3]);
    if (![h, sat, lig, a].every(Number.isFinite)) return null;
    const [r, g, b] = hslToRgb(h, sat, lig);
    return [r, g, b, a];
  }
  return null;
}

/** 위 색(fg)을 아래 색(bg) 위에 겹친 결과 */
function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function mixSrgb(a: RGBA, b: RGBA, weightA: number): RGBA {
  const w = Math.max(0, Math.min(1, weightA));
  return [a[0] * w + b[0] * (1 - w), a[1] * w + b[1] * (1 - w), a[2] * w + b[2] * (1 - w), 1];
}

function luminance([r, g, b]: RGBA): number {
  const lin = (v: number) => {
    const x = v / 255;
    return x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

/** WCAG 대비율 (1~21) */
export function contrastRatio(a: RGBA, b: RGBA): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (l1 + 0.05) / (l2 + 0.05);
}

function bestContrastColor(bgs: RGBA[]): string {
  const dark: RGBA = [17, 24, 39, 1];
  const light: RGBA = [255, 255, 255, 1];
  const minDark = Math.min(...bgs.map((bg) => contrastRatio(dark, bg)));
  const minLight = Math.min(...bgs.map((bg) => contrastRatio(light, bg)));
  return minLight >= minDark ? "#ffffff" : "#111827";
}

/** 배경으로 쓸 수 있는 색들 (그라데이션은 모든 정지점, 그림 배경은 알 수 없음 → null) */
function backgroundColors(bg: Background | undefined, doc?: Presentation | null): RGBA[] | null {
  if (!bg) return null;
  if (bg.type === "solid") {
    const c = parseColor(bg.color, doc);
    return c ? [over(c, [255, 255, 255, 1])] : null;
  }
  if (bg.type === "linearGradient") {
    const cs = bg.stops.map((s) => parseColor(s.color, doc));
    return cs.every((c): c is RGBA => !!c) && cs.length ? cs.map((c) => over(c, [255, 255, 255, 1])) : null;
  }
  return null;
}

function slideBackground(doc: Presentation, slide: Slide): Background {
  if (slide.background) return slide.background;
  const layouts = doc.layouts ?? [];
  const layout = slide.layout ? layouts.find((l) => l.id === slide.layout) : undefined;
  return layout?.background ?? layouts[0]?.background ?? doc.theme.background;
}

/** 요소 아래에 보이는 배경 색: 아래쪽에서 이 요소 가운데를 덮는 가장 위 단색 개체, 없으면 슬라이드 배경 */
function backdropUnder(doc: Presentation, slide: Slide, index: number): RGBA[] | null {
  const el = slide.elements[index];
  const own = el.style.fill;
  if (own.type === "solid") {
    const c = parseColor(own.color, doc);
    if (c && c[3] >= 0.99) return [c];
  }
  const cx = el.frame.x + el.frame.w / 2;
  const cy = el.frame.y + el.frame.h / 2;
  const base = backgroundColors(slideBackground(doc, slide), doc);
  for (let i = index - 1; i >= 0; i--) {
    const b = slide.elements[i];
    const f = b.frame;
    if (cx < f.x || cx > f.x + f.w || cy < f.y || cy > f.y + f.h) continue;
    if (b.style.fill.type === "solid") {
      const c = parseColor(b.style.fill.color, doc);
      if (!c) return null;
      if (c[3] <= 0.01) continue;
      return base ? base.map((bg) => over(c, bg)) : c[3] >= 0.99 ? [c] : null;
    }
    if (b.style.fill.type !== "none" || b.content.type === "image" || b.content.type === "video") return null;
  }
  if (!base) return null;
  if (own.type === "solid") {
    const c = parseColor(own.color, doc);
    return c ? base.map((bg) => over(c, bg)) : null;
  }
  return base;
}

// ---------- 개체 ----------

function plainText(el: Element): string {
  if (el.content.type !== "text") return "";
  return el.content.paragraphs
    .map((p) => p.runs.map((r) => r.text).join(""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function maxFontSize(el: Element): number {
  if (el.content.type !== "text") return 0;
  let max = DEFAULT_TEXT_SIZE;
  for (const p of el.content.paragraphs) {
    for (const r of p.runs) {
      if (r.text.trim() && r.size) max = Math.max(max, r.size);
    }
  }
  return max;
}

const KIND_NAMES: Partial<Record<Element["content"]["type"], string>> = {
  text: "텍스트",
  image: "그림",
  table: "표",
  shape: "도형",
  video: "동영상",
  audio: "오디오",
  chart: "차트",
  diagram: "다이어그램",
  icon: "아이콘",
};

/** 개체 이름: 제목·부제목 개체 틀이면 그 이름, 아니면 종류와 번호 */
export function elementLabel(slide: Slide, el: Element): string {
  const ph = el.placeholder?.kind;
  if (ph === "title") return "제목";
  if (ph === "subtitle") return "부제목";
  const name = KIND_NAMES[el.content.type] ?? "개체";
  const same = slide.elements.filter((e) => e.content.type === el.content.type && !e.placeholder);
  const n = same.indexOf(el) + 1;
  return n > 0 && same.length > 1 ? `${name} ${n}` : name;
}

/** 슬라이드 제목 개체 (제목 개체 틀) */
export function titleElement(slide: Slide): Element | undefined {
  return slide.elements.find((e) => e.placeholder?.kind === "title");
}

const looksLikeUrl = (t: string) => /^(https?:\/\/|www\.|mailto:)\S+$/i.test(t.trim());

const VAGUE_LINKS = new Set([
  "여기",
  "여기를 클릭",
  "여기를 누르세요",
  "클릭",
  "링크",
  "자세히",
  "더 보기",
  "더보기",
  "바로가기",
  "click here",
  "here",
  "link",
  "more",
  "read more",
  "learn more",
]);

export function isVagueLinkText(t: string): boolean {
  return VAGUE_LINKS.has(t.trim().toLowerCase().replace(/\s+/g, " "));
}

export function looksLikeFilename(alt: string): boolean {
  const s = alt.trim();
  if (!s || s.includes("\n")) return false;
  if (!/[/\\]/.test(s) && s.split(/\s+/).length <= 4 && /\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?)$/i.test(s)) return true;
  if (/[/\\][^/\\]+\.(png|jpe?g|gif|webp|svg|bmp|avif|tiff?)$/i.test(s)) return true;
  return /^(img|image|dsc|screenshot|capture|photo|screen[-_ ]?shot)[-_ ]?\d+/i.test(s);
}

// ---------- 검사 ----------

export function checkAccessibility(doc: Presentation | null | undefined): Issue[] {
  if (!doc) return [];
  const issues: Issue[] = [];
  const titles = new Map<string, number[]>();
  const width = doc.meta.size?.width || 1920;
  const height = doc.meta.size?.height || 1080;
  const ptPerPx = 960 / width; // 16:9 슬라이드 폭 13.33in = 960pt
  const firstSlideId = doc.slides[0]?.id ?? "";

  // 문서 수준 검사
  const docTitle = doc.meta.title?.trim() ?? "";
  if (!docTitle || /^(제목 없는 프레젠테이션|untitled|slideflow)$/i.test(docTitle)) {
    issues.push({
      kind: "docTitle",
      severity: "warning",
      rule: "WCAG 2.4.2",
      slideId: firstSlideId,
      slideIndex: 0,
      label: "문서",
      detail: docTitle ? `기본 제목("${docTitle}")을 실제 주제로 바꿔 주세요` : "문서 제목이 비어 있습니다",
    });
  }
  const lang = doc.meta.lang?.trim() ?? "";
  if (!lang || !/^[a-zA-Z]{2,3}(-[a-zA-Z0-9]{2,8})*$/.test(lang)) {
    issues.push({
      kind: "docLang",
      severity: "warning",
      rule: "WCAG 3.1.1",
      slideId: firstSlideId,
      slideIndex: 0,
      label: "문서",
      detail: lang ? `언어 코드("${lang}") 형식이 올바르지 않습니다` : "문서 언어(예: ko, en)가 지정되지 않았습니다",
    });
  }

  doc.slides.forEach((slide, si) => {
    const at = (el: Element | undefined) => ({
      slideId: slide.id,
      slideIndex: si,
      elementId: el?.id,
      label: el ? elementLabel(slide, el) : `슬라이드 ${si + 1}`,
    });

    // 제목 & 시맨틱 헤딩 & 읽기 순서
    const title = titleElement(slide);
    const titleText = title ? plainText(title) : "";
    if (!titleText) {
      const headingCandidate = !title
        ? slide.elements.find((e) => e.content.type === "text" && e.frame.y < height * 0.4 && plainText(e) && maxFontSize(e) >= 36)
        : undefined;
      if (headingCandidate) {
        issues.push({
          kind: "semanticHeading",
          severity: "warning",
          rule: "WCAG 1.3.1",
          ...at(headingCandidate),
          detail: "일반 텍스트 상자입니다 (제목 개체 틀을 쓰면 <h1>으로 내보냅니다)",
        });
      } else {
        issues.push({
          kind: "noTitle",
          severity: "warning",
          rule: "WCAG 2.4.2",
          ...at(title),
          detail: title ? "제목 개체 틀이 비어 있습니다" : "제목 개체 틀이 없습니다",
        });
      }
    } else {
      const key = titleText.toLowerCase();
      titles.set(key, [...(titles.get(key) ?? []), si]);
      const firstContent = slide.elements.find((e) => e.content.type !== "text" || plainText(e));
      if (firstContent && firstContent !== title) {
        issues.push({
          kind: "readingOrder",
          severity: "warning",
          rule: "WCAG 1.3.2",
          ...at(title),
          detail: `"${elementLabel(slide, firstContent)}"이(가) 제목보다 먼저 읽힙니다`,
        });
      }
    }

    slide.elements.forEach((el, ei) => {
      const c = el.content;
      const hasInteractive = (el.interactions?.length ?? 0) > 0;

      if (c.type === "image") {
        if (!c.decorative) {
          const alt = c.alt.trim();
          if (!alt) {
            issues.push({ kind: "altText", severity: "error", rule: "WCAG 1.1.1", ...at(el), detail: "그림 설명이 비어 있습니다" });
          } else if (looksLikeFilename(alt)) {
            issues.push({ kind: "altText", severity: "error", rule: "WCAG 1.1.1", ...at(el), detail: `파일 이름("${alt}") 대신 그림 내용을 설명해 주세요` });
          }
        }
        if (hasInteractive && (c.decorative || !c.alt.trim() || looksLikeFilename(c.alt))) {
          issues.push({ kind: "interactiveLabel", severity: "warning", rule: "WCAG 4.1.2", ...at(el), detail: "클릭 동작이 있는 그림에 설명이 필요합니다" });
        }
        return;
      }

      if (c.type === "icon" && hasInteractive && !c.name.trim()) {
        issues.push({ kind: "interactiveLabel", severity: "warning", rule: "WCAG 4.1.2", ...at(el), detail: "클릭 동작이 있는 아이콘에 이름이 없습니다" });
      }
      if ((c.type === "shape" || c.type === "ink" || c.type === "model3d" || c.type === "zoom") && hasInteractive) {
        issues.push({ kind: "interactiveLabel", severity: "warning", rule: "WCAG 2.1.1", ...at(el), detail: "비텍스트 대화형 개체 — 설명이나 대체 텍스트를 확인하세요" });
      }

      if (c.type === "table") {
        if (!c.headerRow && c.rows.length > 1) {
          issues.push({ kind: "tableHeader", severity: "error", rule: "WCAG 1.3.1", ...at(el), detail: "첫 행이 머리글로 지정되지 않았습니다" });
        }
        const accent = parseColor(c.accent ?? doc.theme.colors[1] ?? "#2563eb", doc) ?? ([37, 99, 235, 1] as RGBA);
        const white: RGBA = [255, 255, 255, 1];
        const defaultBodyText = parseColor(c.textColor ?? "#1f2937", doc) ?? ([31, 41, 55, 1] as RGBA);
        const tblPt = (c.fontSize || 24) * ptPerPx;
        let worstRatio = Infinity;
        let worstNeed = 4.5;
        c.rows.forEach((row, ri) => {
          const isHdr = c.headerRow && ri === 0;
          const isBanded = c.bandedRows && !isHdr && (ri - (c.headerRow ? 1 : 0)) % 2 === 0;
          row.cells.forEach((cell, ci) => {
            if (!cell.text.trim()) return;
            const bg = cell.fill ? parseColor(cell.fill, doc) : isHdr ? accent : mixSrgb(accent, white, isBanded ? 0.2 : 0.06);
            if (!bg) return;
            const fg = cell.color ? parseColor(cell.color, doc) : isHdr ? white : defaultBodyText;
            if (!fg) return;
            const bold = cell.bold || isHdr || (c.firstColumn && ci === 0);
            const need = tblPt >= 18 || (bold && tblPt >= 14) ? 3 : 4.5;
            const ratio = contrastRatio(over(fg, over(bg, white)), over(bg, white));
            if (ratio < need && ratio / need < worstRatio / worstNeed) {
              worstRatio = ratio;
              worstNeed = need;
            }
          });
        });
        if (worstRatio < Infinity) {
          issues.push({
            kind: "contrast",
            severity: worstNeed > 3 && worstRatio < 3 ? "error" : "warning",
            rule: "WCAG 1.4.3",
            ...at(el),
            detail: `표 셀 대비 ${worstRatio.toFixed(1)}:1 (필요 ${worstNeed}:1)`,
          });
        }
        return;
      }

      if (c.type === "chart") {
        if (!c.title.trim()) {
          issues.push({ kind: "chartTitle", severity: "warning", rule: "WCAG 1.1.1", ...at(el), detail: "차트 제목이 비어 있습니다" });
        }
        return;
      }

      if (c.type === "diagram") {
        const base = parseColor(c.color ?? doc.theme.colors[1] ?? "#2563eb", doc);
        if (base && c.palette === "accent") {
          const white: RGBA = [255, 255, 255, 1];
          const ratio = contrastRatio(white, over(base, white));
          if (ratio < 4.5) {
            issues.push({
              kind: "contrast",
              severity: ratio < 3 ? "error" : "warning",
              rule: "WCAG 1.4.3",
              ...at(el),
              detail: `다이어그램 배경 대비 ${ratio.toFixed(1)}:1 (흰 글자 기준 4.5:1 권장)`,
            });
          }
        }
        return;
      }

      if (c.type !== "text") return;

      const runs = c.paragraphs.flatMap((p) => p.runs);
      const links = runs.filter((r) => r.link && (looksLikeUrl(r.text) || isVagueLinkText(r.text)));
      if (links.length) {
        issues.push({ kind: "linkText", severity: "warning", rule: "WCAG 2.4.4", ...at(el), detail: `"${links[0].text.trim().slice(0, 40)}"` });
      }
      if (hasInteractive && !plainText(el)) {
        issues.push({ kind: "interactiveLabel", severity: "warning", rule: "WCAG 4.1.2", ...at(el), detail: "빈 텍스트 버튼 — 설명 텍스트가 필요합니다" });
      }

      let minStageSize = Infinity;
      let worst: { ratio: number; need: number; suggested: string } | null = null;
      let backdrop: RGBA[] | null | undefined;
      for (const p of c.paragraphs) {
        for (const r of p.runs) {
          if (!r.text.trim()) continue;
          const stageFontPx = (r.size ?? DEFAULT_TEXT_SIZE) * (1920 / width);
          if (stageFontPx < 14 && stageFontPx < minStageSize) minStageSize = stageFontPx;

          const fg = parseColor(r.color ?? doc.theme.colors[0], doc);
          if (!fg) continue;
          backdrop ??= r.highlight ? null : backdropUnder(doc, slide, ei);
          const bgs = r.highlight ? backgroundColors({ type: "solid", color: r.highlight }, doc) : backdrop;
          if (!bgs) continue;
          const ratio = Math.min(...bgs.map((bg) => contrastRatio(over(fg, bg), bg)));
          const pt = (r.size ?? DEFAULT_TEXT_SIZE) * ptPerPx;
          const bold = r.bold || (r.weight ?? 400) >= 600;
          const need = pt >= 18 || (bold && pt >= 14) ? 3 : 4.5;
          if (ratio < need && (!worst || ratio / need < worst.ratio / worst.need)) {
            worst = { ratio, need, suggested: bestContrastColor(bgs) };
          }
        }
      }
      if (minStageSize < 14) {
        issues.push({ kind: "smallText", severity: "warning", rule: "WCAG 1.4.4", ...at(el), detail: `글자 크기 ${minStageSize.toFixed(0)}px (최소 14px 권장)` });
      }
      if (worst) {
        issues.push({
          kind: "contrast",
          severity: worst.need > 3 && worst.ratio < 3 ? "error" : "warning",
          rule: "WCAG 1.4.3",
          ...at(el),
          detail: `대비 ${worst.ratio.toFixed(1)}:1 (필요 ${worst.need}:1)`,
          suggestedColor: worst.suggested,
        });
      }
    });
  });

  for (const idx of titles.values()) {
    if (idx.length < 2) continue;
    for (const si of idx) {
      const slide = doc.slides[si];
      const title = titleElement(slide);
      const others = idx.filter((x) => x !== si).map((x) => x + 1);
      issues.push({
        kind: "dupTitle",
        severity: "warning",
        rule: "WCAG 2.4.2",
        slideId: slide.id,
        slideIndex: si,
        elementId: title?.id,
        label: "제목",
        detail: `슬라이드 ${others.join(", ")}와 제목이 같습니다`,
      });
    }
  }

  const rank = (i: Issue) => (i.severity === "error" ? 0 : 1);
  return issues.sort((a, b) => rank(a) - rank(b) || a.slideIndex - b.slideIndex);
}

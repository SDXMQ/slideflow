import type { Background, Color, Element, Id, Presentation, Slide } from "../model.ts";

/**
 * 접근성 검사 (검토 탭 → 접근성 창). 문서 모델만 보고 문제를 찾는다.
 * - 오류: 그림 대체 텍스트 없음, 표 머리글 행 없음
 * - 경고: 슬라이드 제목 없음·중복, 제목이 먼저 읽히지 않음(읽기 순서 = 개체 순서), 텍스트 색 대비 낮음, 주소 그대로인 링크 텍스트
 * 읽기 순서는 화면 읽기 프로그램이 읽는 순서로, 내보낸 HTML 의 요소 순서(맨 뒤 개체가 먼저)와 같다.
 */

export type IssueKind = "altText" | "tableHeader" | "noTitle" | "dupTitle" | "readingOrder" | "contrast" | "linkText";
export type Severity = "error" | "warning";

export interface Issue {
  kind: IssueKind;
  severity: Severity;
  slideId: Id;
  slideIndex: number;
  elementId?: Id;
  /** 개체 이름 (예: "그림 2", "제목") */
  label: string;
  /** 사람이 읽을 설명 */
  detail: string;
}

export const ISSUE_TITLES: Record<IssueKind, string> = {
  altText: "대체 텍스트 없음",
  tableHeader: "표 머리글 없음",
  noTitle: "슬라이드 제목 없음",
  dupTitle: "슬라이드 제목 중복",
  readingOrder: "읽기 순서 확인",
  contrast: "텍스트 대비가 낮음",
  linkText: "링크 텍스트가 주소 그대로",
};

export const ISSUE_HELP: Record<IssueKind, string> = {
  altText: "화면 읽기 프로그램이 그림을 설명할 수 있도록 무엇이 보이는지 한두 문장으로 적어 주세요.",
  tableHeader: "첫 행을 머리글로 지정하면 화면 읽기 프로그램이 각 칸의 제목을 함께 읽습니다.",
  noTitle: "제목 개체 틀에 제목을 넣으면 슬라이드를 찾고 구분하기 쉬워집니다.",
  dupTitle: "슬라이드마다 다른 제목을 쓰면 목록에서 슬라이드를 구분할 수 있습니다.",
  readingOrder: "제목이 가장 먼저 읽히도록 순서를 바꾸면 슬라이드 내용을 이해하기 쉽습니다.",
  contrast: "글자와 배경의 밝기 차이를 키우면 시력이 낮은 사람도 읽기 쉽습니다 (권장 4.5:1, 큰 글자 3:1).",
  linkText: "주소 대신 링크가 가는 곳을 설명하는 글을 쓰면 링크 목적을 알기 쉽습니다.",
};

const DEFAULT_TEXT_SIZE = 24;

// ---------- 색 ----------

type RGBA = [number, number, number, number];

/** #rgb, #rrggbb, #rrggbbaa, rgb(), rgba() 만 읽는다. 그 밖(변수·이름 등)은 null */
export function parseColor(c: Color | null | undefined): RGBA | null {
  if (!c) return null;
  const s = c.trim().toLowerCase();
  if (s === "transparent") return [0, 0, 0, 0];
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
  return null;
}

/** 위 색(fg)을 아래 색(bg) 위에 겹친 결과 */
function over(fg: RGBA, bg: RGBA): RGBA {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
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

/** 배경으로 쓸 수 있는 색들 (그라데이션은 모든 정지점, 그림 배경은 알 수 없음 → null) */
function backgroundColors(bg: Background | undefined): RGBA[] | null {
  if (!bg) return null;
  if (bg.type === "solid") {
    const c = parseColor(bg.color);
    return c ? [over(c, [255, 255, 255, 1])] : null;
  }
  if (bg.type === "linearGradient") {
    const cs = bg.stops.map((s) => parseColor(s.color));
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
    const c = parseColor(own.color);
    if (c && c[3] >= 0.99) return [c];
  }
  const cx = el.frame.x + el.frame.w / 2;
  const cy = el.frame.y + el.frame.h / 2;
  const base = backgroundColors(slideBackground(doc, slide));
  for (let i = index - 1; i >= 0; i--) {
    const b = slide.elements[i];
    const f = b.frame;
    if (cx < f.x || cx > f.x + f.w || cy < f.y || cy > f.y + f.h) continue;
    if (b.style.fill.type === "solid") {
      const c = parseColor(b.style.fill.color);
      if (!c) return null;
      if (c[3] <= 0.01) continue;
      return base ? base.map((bg) => over(c, bg)) : c[3] >= 0.99 ? [c] : null;
    }
    // 그림·그라데이션 등 위에 놓인 글자는 판단하지 않는다
    if (b.style.fill.type !== "none" || b.content.type === "image" || b.content.type === "video") return null;
  }
  if (!base) return null;
  if (own.type === "solid") {
    const c = parseColor(own.color);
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

const KIND_NAMES: Partial<Record<Element["content"]["type"], string>> = {
  text: "텍스트",
  image: "그림",
  table: "표",
  shape: "도형",
  video: "동영상",
  chart: "차트",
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

// ---------- 검사 ----------

export function checkAccessibility(doc: Presentation | null | undefined): Issue[] {
  if (!doc) return [];
  const issues: Issue[] = [];
  const titles = new Map<string, number[]>();
  const width = doc.meta.size?.width || 1920;
  const ptPerPx = 960 / width; // 16:9 슬라이드 폭 13.33in = 960pt

  doc.slides.forEach((slide, si) => {
    const at = (el: Element | undefined) => ({ slideId: slide.id, slideIndex: si, elementId: el?.id, label: el ? elementLabel(slide, el) : `슬라이드 ${si + 1}` });

    // 제목
    const title = titleElement(slide);
    const titleText = title ? plainText(title) : "";
    if (!titleText) {
      issues.push({ kind: "noTitle", severity: "warning", ...at(title), detail: title ? "제목 개체 틀이 비어 있습니다" : "제목 개체 틀이 없습니다" });
    } else {
      const key = titleText.toLowerCase();
      titles.set(key, [...(titles.get(key) ?? []), si]);
      // 읽기 순서: 내용이 있는 개체 중 제목이 맨 처음(맨 뒤)이어야 한다
      const firstContent = slide.elements.find((e) => e.content.type !== "text" || plainText(e));
      if (firstContent && firstContent !== title) {
        issues.push({ kind: "readingOrder", severity: "warning", ...at(title), detail: `"${elementLabel(slide, firstContent)}"이(가) 제목보다 먼저 읽힙니다` });
      }
    }

    slide.elements.forEach((el, ei) => {
      const c = el.content;
      if (c.type === "image" && !c.alt.trim()) {
        issues.push({ kind: "altText", severity: "error", ...at(el), detail: "그림 설명이 비어 있습니다" });
      }
      if (c.type === "table" && !c.headerRow && c.rows.length > 1) {
        issues.push({ kind: "tableHeader", severity: "error", ...at(el), detail: "첫 행이 머리글로 지정되지 않았습니다" });
      }
      if (c.type !== "text") return;

      // 링크 텍스트
      const links = c.paragraphs.flatMap((p) => p.runs).filter((r) => r.link && looksLikeUrl(r.text));
      if (links.length) {
        issues.push({ kind: "linkText", severity: "warning", ...at(el), detail: `"${links[0].text.trim().slice(0, 40)}"` });
      }

      // 대비: 런마다 계산해 가장 낮은 값 하나만 보고
      let worst: { ratio: number; need: number } | null = null;
      let backdrop: RGBA[] | null | undefined;
      for (const p of c.paragraphs) {
        for (const r of p.runs) {
          if (!r.text.trim()) continue;
          const fg = parseColor(r.color ?? doc.theme.colors[0]);
          if (!fg) continue;
          backdrop ??= r.highlight ? null : backdropUnder(doc, slide, ei);
          const bgs = r.highlight ? backgroundColors({ type: "solid", color: r.highlight }) : backdrop;
          if (!bgs) continue;
          const ratio = Math.min(...bgs.map((bg) => contrastRatio(over(fg, bg), bg)));
          const pt = (r.size ?? DEFAULT_TEXT_SIZE) * ptPerPx;
          const bold = r.bold || (r.weight ?? 400) >= 600;
          const need = pt >= 18 || (bold && pt >= 14) ? 3 : 4.5;
          if (ratio < need && (!worst || ratio / need < worst.ratio / worst.need)) worst = { ratio, need };
        }
      }
      if (worst) {
        issues.push({ kind: "contrast", severity: "warning", ...at(el), detail: `대비 ${worst.ratio.toFixed(1)}:1 (필요 ${worst.need}:1)` });
      }
    });
  });

  for (const idx of titles.values()) {
    if (idx.length < 2) continue;
    for (const si of idx) {
      const slide = doc.slides[si];
      const title = titleElement(slide);
      const others = idx.filter((x) => x !== si).map((x) => x + 1);
      issues.push({ kind: "dupTitle", severity: "warning", slideId: slide.id, slideIndex: si, elementId: title?.id, label: "제목", detail: `슬라이드 ${others.join(", ")}와 제목이 같습니다` });
    }
  }

  const rank = (i: Issue) => (i.severity === "error" ? 0 : 1);
  return issues.sort((a, b) => rank(a) - rank(b) || a.slideIndex - b.slideIndex);
}

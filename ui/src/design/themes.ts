import type { Background, FontRef, Theme } from "../model.ts";

/**
 * SlideFlow 기본 테마 (모두 자체 제작한 이름·색 조합). 글꼴은 CDN 웹폰트 + 시스템 폴백 (DESIGN §6).
 * colors[0] = 기본 글자색 (코어가 섹션 color 로 내보냄), colors[1..] = 강조색.
 */

const SANS = ["Malgun Gothic", "Apple SD Gothic Neo", "sans-serif"];
const SERIF = ["Batang", "AppleMyungjo", "serif"];

const google = (family: string, weights = "400;700") =>
  `https://fonts.googleapis.com/css2?family=${family.replace(/ /g, "+")}:wght@${weights}&display=swap`;

export const FONTS = {
  pretendard: {
    family: "Pretendard",
    cssUrl: "https://cdn.jsdelivr.net/gh/orioncactus/pretendard@v1.3.9/dist/web/variable/pretendardvariable-dynamic-subset.min.css",
    fallback: SANS,
  },
  notoSans: { family: "Noto Sans KR", cssUrl: google("Noto Sans KR"), fallback: SANS },
  notoSerif: { family: "Noto Serif KR", cssUrl: google("Noto Serif KR"), fallback: SERIF },
  plex: { family: "IBM Plex Sans KR", cssUrl: google("IBM Plex Sans KR"), fallback: SANS },
  gowunDodum: { family: "Gowun Dodum", cssUrl: google("Gowun Dodum", "400"), fallback: SANS },
  gowunBatang: { family: "Gowun Batang", cssUrl: google("Gowun Batang"), fallback: SERIF },
  myeongjo: { family: "Nanum Myeongjo", cssUrl: google("Nanum Myeongjo", "400;700;800"), fallback: SERIF },
  blackHan: { family: "Black Han Sans", cssUrl: google("Black Han Sans", "400"), fallback: SANS },
  doHyeon: { family: "Do Hyeon", cssUrl: google("Do Hyeon", "400"), fallback: SANS },
  jua: { family: "Jua", cssUrl: google("Jua", "400"), fallback: SANS },
  system: { family: "Malgun Gothic", fallback: ["Apple SD Gothic Neo", "sans-serif"] },
} satisfies Record<string, FontRef>;

const solid = (color: string): Background => ({ type: "solid", color });
const grad = (angle: number, ...colors: string[]): Background => ({
  type: "linearGradient",
  angle,
  stops: colors.map((color, i) => ({ color, offset: colors.length > 1 ? i / (colors.length - 1) : 0 })),
});

export const THEMES: Theme[] = [
  { name: "여백", colors: ["#1f2933", "#3b82f6", "#f97316", "#10b981", "#8b5cf6", "#ffffff"], fonts: { heading: FONTS.pretendard, body: FONTS.pretendard }, background: solid("#ffffff") },
  { name: "새벽 안개", colors: ["#1e293b", "#6366f1", "#0ea5e9", "#f472b6", "#94a3b8", "#f8fafc"], fonts: { heading: FONTS.gowunDodum, body: FONTS.pretendard }, background: grad(160, "#eef2ff", "#e0f2fe", "#fdf2f8") },
  { name: "한지", colors: ["#3b2f2a", "#b45309", "#7c2d12", "#4d7c0f", "#a16207", "#f5efe3"], fonts: { heading: FONTS.myeongjo, body: FONTS.gowunBatang }, background: solid("#f5efe3") },
  { name: "심해", colors: ["#e6f1ff", "#38bdf8", "#22d3ee", "#a78bfa", "#facc15", "#0b1d3a"], fonts: { heading: FONTS.plex, body: FONTS.plex }, background: grad(180, "#0b1d3a", "#123d6b") },
  { name: "숲길", colors: ["#ecfdf3", "#4ade80", "#facc15", "#2dd4bf", "#fb923c", "#0f2a1d"], fonts: { heading: FONTS.doHyeon, body: FONTS.notoSans }, background: grad(135, "#0f2a1d", "#1f4d36") },
  { name: "노을", colors: ["#ffffff", "#fde047", "#7c3aed", "#1e1b4b", "#fb7185", "#ff8a65"], fonts: { heading: FONTS.blackHan, body: FONTS.pretendard }, background: grad(135, "#ff9a8b", "#ff6a88", "#ff99ac") },
  { name: "먹", colors: ["#f5f5f4", "#e11d48", "#fafaf9", "#a8a29e", "#f59e0b", "#111111"], fonts: { heading: FONTS.notoSerif, body: FONTS.notoSans }, background: solid("#111111") },
  { name: "라벤더 들판", colors: ["#2e1065", "#8b5cf6", "#ec4899", "#14b8a6", "#f59e0b", "#f5f3ff"], fonts: { heading: FONTS.jua, body: FONTS.pretendard }, background: solid("#f3effc") },
  { name: "시트러스", colors: ["#3a2e00", "#f97316", "#84cc16", "#eab308", "#06b6d4", "#fffbea"], fonts: { heading: FONTS.doHyeon, body: FONTS.plex }, background: grad(120, "#fffbea", "#fef3c7") },
  { name: "북극광", colors: ["#f8fafc", "#34d399", "#22d3ee", "#c084fc", "#f472b6", "#0f0c29"], fonts: { heading: FONTS.plex, body: FONTS.plex }, background: grad(150, "#0f0c29", "#302b63", "#24243e") },
  { name: "콘크리트", colors: ["#262626", "#ef4444", "#525252", "#0ea5e9", "#a3a3a3", "#e5e5e5"], fonts: { heading: FONTS.blackHan, body: FONTS.plex }, background: solid("#e5e5e5") },
];

/** 적용 범위 > 색: 강조색 세트 (글자색 colors[0]은 현재 테마 것을 유지) */
export const PALETTES: { name: string; accents: string[] }[] = [
  { name: "선명", accents: ["#3b82f6", "#f97316", "#10b981", "#8b5cf6", "#ffffff"] },
  { name: "바다", accents: ["#0ea5e9", "#0284c7", "#22d3ee", "#164e63", "#e0f2fe"] },
  { name: "숲", accents: ["#16a34a", "#65a30d", "#ca8a04", "#14532d", "#ecfccb"] },
  { name: "저녁놀", accents: ["#f43f5e", "#fb923c", "#facc15", "#7c3aed", "#fff1f2"] },
  { name: "흑백", accents: ["#404040", "#737373", "#a3a3a3", "#171717", "#fafafa"] },
  { name: "파스텔", accents: ["#a5b4fc", "#fbcfe8", "#bbf7d0", "#fde68a", "#f8fafc"] },
  { name: "네온", accents: ["#22d3ee", "#e879f9", "#a3e635", "#fde047", "#0f172a"] },
  { name: "대지", accents: ["#a16207", "#78350f", "#65a30d", "#57534e", "#fef3c7"] },
];

/** 적용 범위 > 글꼴: 제목/본문 글꼴 쌍 */
export const FONT_PAIRS: { name: string; heading: FontRef; body: FontRef }[] = [
  { name: "프리텐다드", heading: FONTS.pretendard, body: FONTS.pretendard },
  { name: "노토 산스 / 노토 세리프", heading: FONTS.notoSerif, body: FONTS.notoSans },
  { name: "IBM 플렉스", heading: FONTS.plex, body: FONTS.plex },
  { name: "고운 돋움 / 고운 바탕", heading: FONTS.gowunDodum, body: FONTS.gowunBatang },
  { name: "나눔명조", heading: FONTS.myeongjo, body: FONTS.myeongjo },
  { name: "블랙한산스 / 프리텐다드", heading: FONTS.blackHan, body: FONTS.pretendard },
  { name: "도현 / 노토 산스", heading: FONTS.doHyeon, body: FONTS.notoSans },
  { name: "주아 / 프리텐다드", heading: FONTS.jua, body: FONTS.pretendard },
  { name: "시스템 (맑은 고딕)", heading: FONTS.system, body: FONTS.system },
];

/** 그라디언트 배경 프리셋 */
export const GRADIENTS: Background[] = [
  grad(135, "#667eea", "#764ba2"),
  grad(135, "#f6d365", "#fda085"),
  grad(135, "#84fab0", "#8fd3f4"),
  grad(135, "#a18cd1", "#fbc2eb"),
  grad(160, "#0f2027", "#203a43", "#2c5364"),
  grad(135, "#ff9a8b", "#ff6a88", "#ff99ac"),
  grad(180, "#e0eafc", "#cfdef3"),
  grad(135, "#232526", "#414345"),
];

/** 배경 → CSS background 값 (미리 보기용, 이미지는 회색) */
export function backgroundCss(bg: Background | undefined): string {
  if (!bg) return "transparent";
  if (bg.type === "solid") return bg.color;
  if (bg.type === "linearGradient") {
    const list = bg.stops.map((s) => `${s.color} ${s.offset * 100}%`).join(", ");
    return bg.shape === "radial" ? `radial-gradient(circle farthest-corner at 50% 50%, ${list})` : `linear-gradient(${bg.angle}deg, ${list})`;
  }
  return "#6b7280";
}

/** 웹폰트 CSS 를 <head> 에 한 번씩 불러온다 (CSP style-src 허용 도메인만) */
export function ensureFontLinks(fonts: FontRef[]) {
  for (const f of fonts) {
    const url = f.cssUrl;
    if (!url || !url.startsWith("https://")) continue;
    if (document.head.querySelector(`link[data-sf-font="${CSS.escape(url)}"]`)) continue;
    const link = document.createElement("link");
    link.rel = "stylesheet";
    link.href = url;
    link.dataset.sfFont = url;
    document.head.appendChild(link);
  }
}

export const fontStack = (f: FontRef) => [f.family, ...f.fallback].map((n) => (/^(serif|sans-serif|monospace)$/.test(n) ? n : `'${n}'`)).join(", ");

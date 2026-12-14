import type { Background, Theme } from "../model.ts";

export interface ThemeVariant {
  id: string;
  name: string;
  theme: Theme;
}

export interface BackgroundStylePreset {
  id: string;
  label: string;
  background: Background;
}

function parseHex(hex: string): [number, number, number] | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) {
    const s = /^#([0-9a-f]{3})$/i.exec(hex.trim());
    if (!s) return null;
    const [r, g, b] = s[1].split("").map((ch) => parseInt(ch + ch, 16));
    return [r, g, b];
  }
  const n = parseInt(m[1], 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixHex(a: string, b: string, t: number): string {
  const ca = parseHex(a);
  const cb = parseHex(b);
  if (!ca || !cb) return a;
  const k = Math.max(0, Math.min(1, t));
  const toHex = (v: number) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0");
  return `#${toHex(ca[0] + (cb[0] - ca[0]) * k)}${toHex(ca[1] + (cb[1] - ca[1]) * k)}${toHex(ca[2] + (cb[2] - ca[2]) * k)}`;
}

const solid = (color: string): Background => ({ type: "solid", color });

const linear = (angle: number, ...colors: string[]): Background => ({
  type: "linearGradient",
  angle,
  stops: colors.map((color, i) => ({ color, offset: colors.length > 1 ? i / (colors.length - 1) : 0 })),
});

const radial = (...colors: string[]): Background => ({
  type: "linearGradient",
  shape: "radial",
  angle: 0,
  stops: colors.map((color, i) => ({ color, offset: colors.length > 1 ? i / (colors.length - 1) : 0 })),
});

/** 현재 테마를 바탕으로 4종의 변형(기본·강조 전환·밝은 톤·다크 톤)을 만든다 */
export function themeVariantsOf(theme: Theme): ThemeVariant[] {
  const c0 = theme.colors[0] ?? "#111827";
  const a1 = theme.colors[1] ?? "#2563eb";
  const a2 = theme.colors[2] ?? "#f59e0b";
  const a3 = theme.colors[3] ?? "#10b981";
  const rest = theme.colors.slice(4);
  const fonts = { heading: { ...theme.fonts.heading }, body: { ...theme.fonts.body } };

  return [
    {
      id: "default",
      name: "기본",
      theme: { ...theme, colors: [...theme.colors], fonts, background: structuredClone(theme.background) },
    },
    {
      id: "accent-swap",
      name: "강조 전환",
      theme: {
        ...theme,
        colors: [c0, a2, a1, a3, ...rest],
        fonts,
        background: structuredClone(theme.background),
      },
    },
    {
      id: "light-tone",
      name: "밝은 톤",
      theme: {
        ...theme,
        colors: ["#111827", a1, a2, a3, ...rest],
        fonts,
        background: linear(160, "#ffffff", mixHex("#ffffff", a1, 0.12)),
      },
    },
    {
      id: "dark-tone",
      name: "다크 톤",
      theme: {
        ...theme,
        colors: ["#f8fafc", mixHex(a1, "#ffffff", 0.15), a2, a3, ...rest],
        fonts,
        background: linear(160, "#0f172a", mixHex("#0f172a", a1, 0.28)),
      },
    },
  ];
}

/** 테마 색 기반 배경 스타일 프리셋 12종 (단색 4 · 선형 그라디언트 4 · 방사형 그라디언트 4) */
export function backgroundStylesOf(theme: Theme): BackgroundStylePreset[] {
  const a1 = theme.colors[1] ?? "#2563eb";
  const a2 = theme.colors[2] ?? "#f59e0b";
  const a3 = theme.colors[3] ?? "#10b981";
  const ink = theme.colors[0] ?? "#111827";

  return [
    { id: "solid-1", label: "순백", background: solid("#ffffff") },
    { id: "solid-2", label: "연한 강조 틴트", background: solid(mixHex("#ffffff", a1, 0.12)) },
    { id: "solid-3", label: "은은한 미색", background: solid(mixHex("#f8fafc", a2, 0.14)) },
    { id: "solid-4", label: "짙은 슬레이트", background: solid(mixHex("#0f172a", a1, 0.2)) },
    { id: "lin-1", label: "부드러운 밝은 그라디언트", background: linear(135, "#ffffff", mixHex("#ffffff", a1, 0.18)) },
    { id: "lin-2", label: "이중 강조 파스텔", background: linear(145, mixHex("#ffffff", a1, 0.16), mixHex("#ffffff", a2, 0.18)) },
    { id: "lin-3", label: "강조 그라디언트", background: linear(135, a1, mixHex(a1, a3, 0.65)) },
    { id: "lin-4", label: "심야 그라디언트", background: linear(165, "#0f172a", mixHex("#0f172a", a1, 0.35), mixHex("#111827", a2, 0.2)) },
    { id: "rad-1", label: "밝은 중앙 광원", background: radial("#ffffff", mixHex("#ffffff", a1, 0.22)) },
    { id: "rad-2", label: "따뜻한 후광", background: radial("#fffbeb", mixHex("#ffffff", a2, 0.26)) },
    { id: "rad-3", label: "부드러운 잉크 톤", background: radial(mixHex("#f8fafc", a1, 0.14), mixHex(ink, "#ffffff", 0.72)) },
    { id: "rad-4", label: "스포트라이트 다크", background: radial(mixHex("#1e293b", a1, 0.32), "#090d16") },
  ];
}

import type { Color, Element, GradientShape, GradientStop } from "../model.ts";
import { CSS_SHAPES } from "../shapes/catalog.ts";

/**
 * 서식 창의 "CSS 복사"(프론트엔드 모드): 선택 개체의 상자와 모양을 CSS 로 옮긴다.
 * 내보내기(crates/slideflow-core/src/export/html.rs 의 frame_css·style_css)와 같은 규칙을 따른다.
 */

const n = (v: number) => String(Math.round(v * 100) / 100);

export function linearGradientCss(angle: number, stops: GradientStop[], shape?: GradientShape): string {
  const list = stops.map((s) => `${s.color} ${n(Math.min(1, Math.max(0, s.offset)) * 100)}%`).join(", ");
  // 방사형: 가운데에서 바깥 모서리까지 (코어 html.rs radial_gradient 와 같음)
  if (shape === "radial") return `radial-gradient(circle farthest-corner at 50% 50%, ${list})`;
  return `linear-gradient(${n(angle)}deg, ${list})`;
}

/** 개체 하나를 CSS 선언 목록으로 (슬라이드 왼쪽 위 기준 절대 위치) */
export function cssDeclarations(el: Element): [string, string][] {
  const f = el.frame;
  const st = el.style;
  const out: [string, string][] = [
    ["position", "absolute"],
    ["left", `${n(f.x)}px`],
    ["top", `${n(f.y)}px`],
    ["width", `${n(f.w)}px`],
    ["height", `${n(f.h)}px`],
  ];
  if (f.rotation) out.push(["transform", `rotate(${n(f.rotation)}deg)`]);
  const shape = el.content.type === "shape" ? el.content.shape : null;
  // 사각형·타원 말고 도형은 SVG 로 그린다 (채우기·선은 CSS 가 아님)
  const boxShape = shape === null || CSS_SHAPES.has(shape);
  if (boxShape) {
    if (st.fill.type === "solid") out.push(["background", st.fill.color]);
    if (st.fill.type === "linearGradient") out.push(["background", linearGradientCss(st.fill.angle, st.fill.stops, st.fill.shape)]);
  }
  if (st.border && boxShape) out.push(["border", `${n(st.border.width)}px ${st.border.style} ${st.border.color}`]);
  if (shape === "ellipse") out.push(["border-radius", "50%"]);
  else if (st.radius > 0 && boxShape) out.push(["border-radius", `${n(st.radius)}px`]);
  if (st.shadow) {
    const s = st.shadow;
    out.push(["box-shadow", `${n(s.x)}px ${n(s.y)}px ${n(s.blur)}px ${n(s.spread)}px ${s.color}`]);
  }
  if (st.opacity < 1) out.push(["opacity", n(Math.max(0, st.opacity))]);
  if (st.blur > 0) out.push(["filter", `blur(${n(st.blur)}px)`]);
  if (st.backdropBlur > 0) out.push(["backdrop-filter", `blur(${n(st.backdropBlur)}px)`]);
  return out;
}

/** 여러 개체를 `.이름 { ... }` 규칙들로 */
export function cssRules(els: Element[]): string {
  return els
    .map((el) => {
      const body = cssDeclarations(el)
        .map(([k, v]) => `  ${k}: ${v};`)
        .join("\n");
      return `.${el.id} {\n${body}\n}`;
    })
    .join("\n\n");
}

/** `#rrggbb` / `#rgb` / `rgb()` / `rgba()` 를 색(hex)과 불투명도(0~1)로. 모르는 형식은 검정 25%. */
export function splitColor(c: Color): { hex: string; alpha: number } {
  const hex = (r: number, g: number, b: number) => "#" + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, "0")).join("");
  const s = c.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})([0-9a-f]{2})?$/.exec(s);
  if (m) return { hex: "#" + m[1], alpha: m[2] ? parseInt(m[2], 16) / 255 : 1 };
  m = /^#([0-9a-f])([0-9a-f])([0-9a-f])$/.exec(s);
  if (m) return { hex: "#" + m[1] + m[1] + m[2] + m[2] + m[3] + m[3], alpha: 1 };
  m = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)(?:[\s,/]+([\d.]+)(%?))?\s*\)$/.exec(s);
  if (m) {
    const a = m[4] === undefined ? 1 : Number(m[4]) / (m[5] ? 100 : 1);
    return { hex: hex(+m[1], +m[2], +m[3]), alpha: Math.min(1, Math.max(0, a)) };
  }
  return { hex: "#000000", alpha: 0.25 };
}

export function joinColor(hex: string, alpha: number): Color {
  if (alpha >= 1) return hex;
  const v = parseInt(hex.slice(1), 16);
  return `rgba(${(v >> 16) & 255}, ${(v >> 8) & 255}, ${v & 255}, ${Math.round(alpha * 100) / 100})`;
}

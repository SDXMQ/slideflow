import type { DesignToken, Presentation, TokenKind } from "../model.ts";

type HasTokens = Pick<Presentation, "tokens"> | null | undefined;
import { editor } from "./store.ts";

/**
 * 디자인 토큰 (프론트엔드 모드). 색·글꼴 토큰은 개체 값에 `var(--이름)` 으로 들어가고,
 * 간격 토큰은 오토 레이아웃의 간격·여백에 이름으로 연결된다. 내보내면 CSS 변수가 된다.
 */

export const TOKEN_KIND_LABEL: Record<TokenKind, string> = { color: "색", font: "글꼴", spacing: "간격" };

export const tokenVar = (name: string) => `var(--${name})`;

/** `var(--이름)` 이면 이름 */
export function tokenName(value: string | null | undefined): string | null {
  const m = /^var\(--([A-Za-z][A-Za-z0-9_-]*)\)$/.exec(value ?? "");
  return m ? m[1] : null;
}

export function tokensOf(doc: HasTokens, kind?: TokenKind): DesignToken[] {
  const all = doc?.tokens ?? [];
  return kind ? all.filter((t) => t.kind === kind) : all;
}

/** 색 값이 토큰이면 실제 색으로 (리본 색 막대·색 입력처럼 슬라이드 밖에서 그릴 때) */
export function resolveColor(doc: HasTokens, value: string): string {
  const name = tokenName(value);
  if (!name) return value;
  return tokensOf(doc, "color").find((t) => t.name === name)?.value ?? value;
}

/** 글꼴 값이 토큰이면 실제 글꼴 이름으로 */
export function resolveFont(doc: HasTokens, value: string): string {
  const name = tokenName(value);
  if (!name) return value;
  return tokensOf(doc, "font").find((t) => t.name === name)?.value ?? value;
}

/** 토큰 목록 저장. renames: [옛 이름, 새 이름] — 쓰던 곳이 새 이름을 따라간다. 지운 토큰을 쓰던 곳은 마지막 값으로 바뀐다 */
export async function saveTokens(tokens: DesignToken[], renames: [string, string][] = []) {
  return editor().apply({ type: "setTokens", tokens, renames });
}

/** 비어 있지 않은 새 이름 (brand, brand-2, …) */
export function freshTokenName(doc: HasTokens, base: string): string {
  const used = new Set(tokensOf(doc).map((t) => t.name));
  if (!used.has(base)) return base;
  for (let i = 2; ; i++) if (!used.has(`${base}-${i}`)) return `${base}-${i}`;
}

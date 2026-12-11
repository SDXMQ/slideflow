import { Extension } from "@tiptap/react";

/**
 * 굵기·자간·강조색·첨자(textStyle), 줄 간격·들여쓰기·간격(문단), 목록 기호(목록 항목)를 Tiptap 이 들고 다니게 하는 전역 속성.
 * 코어 Run.weight / Run.letterSpacing / Paragraph.lineHeight 와 richText.ts 에서 오간다.
 */
/** 문단 속성 (px 숫자) ↔ CSS 속성 */
function pxAttr(name: string, css: string) {
  return {
    [name]: {
      default: null,
      parseHTML: (el: HTMLElement) => {
        const v = parseFloat(el.style.getPropertyValue(css));
        return Number.isFinite(v) ? v : null;
      },
      renderHTML: (a: Record<string, unknown>) => (typeof a[name] === "number" ? { style: `${css}: ${a[name]}px` } : {}),
    },
  };
}

const NUMBER_CSS: Record<string, string> = {
  decimal: "decimal",
  lowerAlpha: "lower-alpha",
  upperAlpha: "upper-alpha",
  lowerRoman: "lower-roman",
  upperRoman: "upper-roman",
  hangul: "hangul",
  hangulConsonant: "hangul-consonant",
};

/** Paragraph.marker → CSS list-style-type (코어 paragraph_css 와 같은 규칙) */
export function markerCss(marker: unknown): string | null {
  if (typeof marker !== "string" || !marker) return null;
  if (NUMBER_CSS[marker]) return NUMBER_CSS[marker];
  const c = [...marker].find((ch) => !/[\p{Cc}"\\<>&]/u.test(ch));
  return c ? `'${c} '` : null;
}

export const SfTypography = Extension.create({
  name: "sfTypography",
  // 위 첨자 Ctrl+Shift+=, 아래 첨자 Ctrl+= (켜져 있으면 끈다)
  addKeyboardShortcuts() {
    const toggle = (v: "super" | "sub") => () => {
      const on = this.editor.getAttributes("textStyle").verticalAlign === v;
      return this.editor
        .chain()
        .focus()
        .setMark("textStyle", { verticalAlign: on ? null : v })
        .removeEmptyTextStyle()
        .run();
    };
    return { "Mod-Shift-=": toggle("super"), "Mod-=": toggle("sub") };
  },
  addGlobalAttributes() {
    return [
      {
        types: ["textStyle"],
        attributes: {
          fontWeight: {
            default: null,
            parseHTML: (el) => el.style.fontWeight || null,
            renderHTML: (a) => (a.fontWeight ? { style: `font-weight: ${a.fontWeight}` } : {}),
          },
          letterSpacing: {
            default: null,
            parseHTML: (el) => el.style.letterSpacing || null,
            renderHTML: (a) => (a.letterSpacing ? { style: `letter-spacing: ${a.letterSpacing}` } : {}),
          },
          backgroundColor: {
            default: null,
            parseHTML: (el) => el.style.backgroundColor || null,
            renderHTML: (a) => (a.backgroundColor ? { style: `background-color: ${a.backgroundColor}` } : {}),
          },
          verticalAlign: {
            default: null,
            parseHTML: (el) => (el.style.verticalAlign === "super" || el.style.verticalAlign === "sub" ? el.style.verticalAlign : null),
            // 코어와 같이 0.65배. FontSize 보다 뒤에 등록돼 있어 이 font-size 가 이긴다
            renderHTML: (a) =>
              a.verticalAlign ? { style: `vertical-align: ${a.verticalAlign}; font-size: calc(${a.fontSize || "1em"} * 0.65)` } : {},
          },
        },
      },
      {
        types: ["paragraph"],
        attributes: {
          lineHeight: {
            default: null,
            parseHTML: (el) => el.style.lineHeight || null,
            renderHTML: (a) => (a.lineHeight ? { style: `line-height: ${a.lineHeight}` } : {}),
          },
          ...pxAttr("indent", "margin-left"),
          ...pxAttr("firstLine", "text-indent"),
          ...pxAttr("spaceBefore", "margin-top"),
          ...pxAttr("spaceAfter", "margin-bottom"),
        },
      },
      {
        // 목록 항목의 기호/번호 형식 (Paragraph.marker)
        types: ["listItem"],
        attributes: {
          marker: {
            default: null,
            parseHTML: (el) => el.getAttribute("data-marker"),
            renderHTML: (a) => {
              const css = markerCss(a.marker);
              return css ? { "data-marker": a.marker, style: `list-style-type: ${css}` } : {};
            },
          },
          markerSize: {
            default: null,
            parseHTML: () => null,
            renderHTML: (a) => (typeof a.markerSize === "number" ? { style: `font-size: ${a.markerSize}px` } : {}),
          },
        },
      },
    ];
  },
});

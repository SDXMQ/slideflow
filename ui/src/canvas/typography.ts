import { Extension } from "@tiptap/react";

/**
 * 굵기·자간(textStyle)과 줄 간격(문단)을 Tiptap 이 들고 다니게 하는 전역 속성.
 * 코어 Run.weight / Run.letterSpacing / Paragraph.lineHeight 와 richText.ts 에서 오간다.
 */
export const SfTypography = Extension.create({
  name: "sfTypography",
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
        },
      },
    ];
  },
});

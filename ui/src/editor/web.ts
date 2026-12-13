/**
 * 프론트엔드 모드(웹 개발) 공용 도우미: 편집 화면용 스타일시트 범위 지정, 코드 보기용 HTML·CSS 만들기.
 * 내보내기 규칙은 crates/slideflow-core/src/export/site.rs (zip) 와 같다.
 */

/**
 * 문서 스타일시트를 편집 화면에 넣을 때 슬라이드 안으로만 적용되게 감싼다.
 * (`body {…}` 같은 규칙이 에디터 화면을 바꾸지 않도록. 내보낸 웹에는 그대로 들어간다)
 */
export function scopeStylesheet(css: string): string {
  return `@scope (.sf-slide) {\n${css}\n}`;
}

/** HTML id·클래스 이름 규칙 (코어 model::is_web_name 과 같음) */
export function isWebName(s: string): boolean {
  return s.length <= 64 && /^[A-Za-z][A-Za-z0-9_-]*$/.test(s);
}

/** 코드 보기에서 너무 긴 data: URI 와 앱 내부 에셋 URL 을 읽기 쉽게 줄여 보여 준다 */
export function shortenDataUris(s: string): string {
  return s
    .replace(/data:([a-z0-9.+/-]+);base64,[A-Za-z0-9+/=]{48,}/gi, (_m, mime: string) => `data:${mime};base64,…`)
    .replace(/(?:http:\/\/sf-asset\.localhost|sf-asset:\/\/localhost)\/\d+\/([A-Za-z0-9_-]+)/g, "assets/$1");
}

/** CSS 선언 문자열을 한 줄에 하나씩 */
function prettyDecls(style: string): string {
  return style
    .split(/;(?![^(]*\))/)
    .map((d) => d.trim())
    .filter(Boolean)
    .map((d) => `  ${d};`)
    .join("\n");
}

/** 들여쓰기한 HTML (태그 단위로 줄바꿈하는 간단한 정리) */
function prettyHtml(node: Element, depth = 0): string {
  const pad = "  ".repeat(depth);
  const attrs = Array.from(node.attributes)
    .map((a) => (a.value === "" ? ` ${a.name}` : ` ${a.name}="${a.value.replace(/"/g, "&quot;")}"`))
    .join("");
  const tag = node.tagName.toLowerCase();
  const kids = Array.from(node.childNodes);
  if (kids.length === 0) return `${pad}<${tag}${attrs}></${tag}>`;
  if (kids.every((k) => k.nodeType === Node.TEXT_NODE)) {
    return `${pad}<${tag}${attrs}>${escapeText(node.textContent ?? "")}</${tag}>`;
  }
  const inner = kids
    .map((k) => {
      if (k.nodeType === Node.ELEMENT_NODE) return prettyHtml(k as Element, depth + 1);
      const t = (k.textContent ?? "").trim();
      return t ? `${pad}  ${escapeText(t)}` : "";
    })
    .filter(Boolean)
    .join("\n");
  return `${pad}<${tag}${attrs}>\n${inner}\n${pad}</${tag}>`;
}

const escapeText = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export interface CodeView {
  html: string;
  css: string;
}

/**
 * 슬라이드 마크업(코어가 그린 `<section class="sf-slide">`)을 zip 내보내기처럼
 * HTML 과 CSS 로 나눈다. `elementIds` 가 있으면 그 개체들만 보여 준다.
 */
export function splitCode(slideHtml: string, elementIds: string[] = [], stylesheet = ""): CodeView {
  const doc = new DOMParser().parseFromString(`<body>${slideHtml}</body>`, "text/html");
  const section = doc.querySelector("section.sf-slide");
  if (!section) return { html: "", css: "" };
  const rules: string[] = [];
  const take = (el: Element, selector: string) => {
    const style = el.getAttribute("style");
    if (style) {
      rules.push(`${selector} {\n${prettyDecls(style)}\n}`);
      el.removeAttribute("style");
    }
  };
  const slideId = section.getAttribute("data-slide-id");
  if (slideId) take(section, `.sf-slide[data-slide-id="${slideId}"]`);
  section.querySelectorAll(":scope > .sf-el, .sf-el").forEach((el) => {
    const id = el.getAttribute("data-el-id");
    if (id) take(el, `.sf-el[data-el-id="${id}"]`);
  });

  let roots: Element[] = [section];
  if (elementIds.length) {
    const want = new Set(elementIds);
    roots = Array.from(section.querySelectorAll(".sf-el")).filter((el) => want.has(el.getAttribute("data-el-id") ?? ""));
    const keep = new Set(elementIds.map((id) => `.sf-el[data-el-id="${id}"]`));
    rules.splice(0, rules.length, ...rules.filter((r) => keep.has(r.slice(0, r.indexOf(" {")))));
  }
  const html = roots.map((r) => prettyHtml(r)).join("\n\n");
  let css = rules.join("\n\n");
  if (stylesheet.trim()) css += `${css ? "\n\n" : ""}/* 문서 스타일시트 */\n${stylesheet.trim()}`;
  return { html: shortenDataUris(html), css: shortenDataUris(css) };
}

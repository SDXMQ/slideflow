import type { Command, Element, Id, MetaProperties, Presentation, Slide } from "../model.ts";

export interface DocumentInspection {
  memoCount: number;
  notesSlides: Id[];
  hiddenSlides: Id[];
  personalInfoFields: string[];
  metadataFields: string[];
  hasProperties: boolean;
}

/** 문서 검사: 숨은 데이터(메모·노트·숨긴 슬라이드·개인 정보·문서 속성) 점검 */
export function inspectDocument(doc: Presentation): DocumentInspection {
  let memoCount = 0;
  let hasMemoAuthor = false;
  const notesSlides: Id[] = [];
  const hiddenSlides: Id[] = [];

  for (const s of doc.slides) {
    if (s.memos?.length) {
      memoCount += s.memos.length;
      if (s.memos.some((m) => !!m.author?.trim())) hasMemoAuthor = true;
    }
    if (s.notes.trim()) notesSlides.push(s.id);
    if (s.hidden) hiddenSlides.push(s.id);
  }

  const personalInfoFields: string[] = [];
  if (doc.meta.author?.trim()) personalInfoFields.push("작성자");
  if (hasMemoAuthor) personalInfoFields.push("메모 작성자");

  const metadataFields: string[] = [];
  if (doc.meta.subject?.trim()) metadataFields.push("주제");
  if (doc.meta.category?.trim()) metadataFields.push("범주");
  if (doc.meta.keywords?.length) metadataFields.push("키워드");

  return {
    memoCount,
    notesSlides,
    hiddenSlides,
    personalInfoFields,
    metadataFields,
    hasProperties: personalInfoFields.length > 0 || metadataFields.length > 0,
  };
}

export interface CleanTargets {
  memos?: boolean;
  notes?: boolean;
  hiddenSlides?: boolean;
  personalInfo?: boolean;
  properties?: boolean;
}

/** 선택한 숨은 데이터를 한 번에 정리하는 커맨드 목록(Undo 가능) */
export function buildCleanCommands(doc: Presentation, targets: CleanTargets): Command[] {
  const cmds: Command[] = [];
  if (targets.memos) {
    for (const s of doc.slides) {
      for (const m of s.memos ?? []) {
        cmds.push({ type: "deleteMemo", slideId: s.id, memoId: m.id });
      }
    }
  } else if (targets.personalInfo) {
    for (const s of doc.slides) {
      for (const m of s.memos ?? []) {
        const cleanedReplies = m.replies?.map((r) => ({ ...r, author: undefined }));
        if (m.author || m.replies?.some((r) => r.author)) {
          cmds.push({
            type: "updateMemo",
            slideId: s.id,
            memo: { ...m, author: undefined, replies: cleanedReplies },
          });
        }
      }
    }
  }
  if (targets.notes) {
    for (const s of doc.slides) {
      if (s.notes.trim()) cmds.push({ type: "setSlideNotes", slideId: s.id, notes: "" });
    }
  }
  if (targets.hiddenSlides && doc.slides.length > 1) {
    let remaining = doc.slides.length;
    for (const s of doc.slides) {
      if (s.hidden && remaining > 1) {
        cmds.push({ type: "deleteSlide", slideId: s.id });
        remaining--;
      }
    }
  }
  if (targets.personalInfo || targets.properties) {
    const m = doc.meta;
    const clearPersonal = !!targets.personalInfo;
    const clearProps = !!targets.properties;
    const nextAuthor = clearPersonal || clearProps ? undefined : m.author;
    const nextSubject = clearProps ? undefined : m.subject;
    const nextCategory = clearProps ? undefined : m.category;
    const nextKeywords = clearProps ? [] : (m.keywords ?? []);
    if (
      nextAuthor !== m.author ||
      nextSubject !== m.subject ||
      nextCategory !== m.category ||
      nextKeywords.length !== (m.keywords?.length ?? 0)
    ) {
      const props: MetaProperties = {
        title: m.title,
        author: nextAuthor,
        subject: nextSubject,
        category: nextCategory,
        keywords: nextKeywords,
        finalized: m.finalized,
        readOnly: m.readOnly,
        passwordHash: m.passwordHash,
      };
      cmds.push({ type: "setMetaProperties", props });
    }
  }
  return cmds;
}

export interface SlideDiff {
  status: "same" | "modified" | "added" | "removed";
  slideId: Id;
  currentIndex: number | null;
  otherIndex: number | null;
  title: string;
  summary: string[];
  currentSlide?: Slide;
  otherSlide?: Slide;
}

function slideHeading(slide: Slide | undefined, fallbackIndex: number): string {
  if (!slide) return `슬라이드 ${fallbackIndex + 1}`;
  for (const el of slide.elements) {
    if (el.content.type === "text") {
      const t = el.content.paragraphs
        .map((p) => p.runs.map((r) => r.text).join(""))
        .join(" ")
        .trim();
      if (t) return t.slice(0, 40);
    }
  }
  return `슬라이드 ${fallbackIndex + 1}`;
}

function slideTextDigest(slide: Slide): string {
  return slide.elements
    .map((e: Element) => {
      if (e.content.type === "text") {
        return e.content.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
      }
      return `${e.content.type}:${Math.round(e.frame.x)},${Math.round(e.frame.y)},${Math.round(e.frame.w)},${Math.round(e.frame.h)}`;
    })
    .join("|");
}

/** 현재 문서와 비교 문서(other)의 슬라이드 단위 차이를 계산한다 */
export function diffPresentations(current: Presentation, other: Presentation): SlideDiff[] {
  const curById = new Map(current.slides.map((s, i) => [s.id, { slide: s, index: i }]));
  const othById = new Map(other.slides.map((s, i) => [s.id, { slide: s, index: i }]));
  const diffs: SlideDiff[] = [];

  current.slides.forEach((s, ci) => {
    const matched = othById.get(s.id) ?? (other.slides[ci] && !curById.has(other.slides[ci].id) ? { slide: other.slides[ci], index: ci } : undefined);
    if (!matched) {
      diffs.push({
        status: "removed",
        slideId: s.id,
        currentIndex: ci,
        otherIndex: null,
        title: slideHeading(s, ci),
        summary: ["비교 문서에 없는 슬라이드(현재 문서에만 있음)"],
        currentSlide: s,
      });
      return;
    }
    const os = matched.slide;
    const reasons: string[] = [];
    if (s.elements.length !== os.elements.length) {
      reasons.push(`개체 수 ${s.elements.length} → ${os.elements.length}`);
    } else if (slideTextDigest(s) !== slideTextDigest(os)) {
      reasons.push("텍스트·요소 내용 변경됨");
    }
    if (s.notes !== os.notes) reasons.push("발표자 노트 변경됨");
    if (JSON.stringify(s.background ?? null) !== JSON.stringify(os.background ?? null)) reasons.push("배경 변경됨");
    if ((s.hidden ?? false) !== (os.hidden ?? false)) reasons.push(os.hidden ? "숨김 설정됨" : "숨김 해제됨");

    diffs.push({
      status: reasons.length ? "modified" : "same",
      slideId: s.id,
      currentIndex: ci,
      otherIndex: matched.index,
      title: slideHeading(os, matched.index),
      summary: reasons.length ? reasons : ["변경 없음"],
      currentSlide: s,
      otherSlide: os,
    });
  });

  const matchedOtherIds = new Set(diffs.filter((d) => d.otherSlide).map((d) => d.otherSlide!.id));
  other.slides.forEach((os, oi) => {
    if (matchedOtherIds.has(os.id)) return;
    diffs.push({
      status: "added",
      slideId: os.id,
      currentIndex: null,
      otherIndex: oi,
      title: slideHeading(os, oi),
      summary: [`비교 문서에 추가된 슬라이드 (개체 ${os.elements.length}개)`],
      otherSlide: os,
    });
  });

  return diffs;
}

export type HandoutLayoutKind = "notesRight" | "notesBelow" | "linesRight";

export interface HandoutHtmlOptions {
  layout: HandoutLayoutKind;
  includeHidden?: boolean;
  header?: string;
  footer?: string;
}

function escHtml(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/** 인쇄·문서 편집기로 바로 열어 인쇄·보관할 수 있는 단일 HTML 유인물을 만든다 */
export function buildHandoutHtml(
  doc: Presentation,
  slideHtml: Record<Id, string>,
  runtimeCss: string,
  opts: HandoutHtmlOptions,
): string {
  const { width, height } = doc.meta.size;
  const thumbW = 460;
  const scale = thumbW / Math.max(1, width);
  const thumbH = Math.round(height * scale);
  const slides = doc.slides.filter((s) => opts.includeHidden || !s.hidden);

  const items = slides
    .map((s, idx) => {
      const markup = slideHtml[s.id] ?? "";
      const notes = s.notes.trim() ? `<p class="ho-notes-text">${escHtml(s.notes).replace(/\n/g, "<br>")}</p>` : `<p class="ho-notes-empty">발표자 노트 없음</p>`;
      const lines = `<div class="ho-lines">${"<i></i>".repeat(6)}</div>`;
      const rightOrBottom = opts.layout === "linesRight" ? lines : notes;
      return `<article class="ho-card ho-${opts.layout}">
  <div class="ho-num">슬라이드 ${idx + 1}</div>
  <div class="ho-body">
    <div class="ho-slide" style="width:${thumbW}px;height:${thumbH}px"><div class="slide-render" style="width:${width}px;height:${height}px;transform:scale(${scale});transform-origin:0 0">${markup}</div></div>
    <div class="ho-note-col">${rightOrBottom}</div>
  </div>
</article>`;
    })
    .join("\n");

  const header = opts.header?.trim() ? `<header class="ho-hf">${escHtml(opts.header.trim())}</header>` : "";
  const footer = opts.footer?.trim() ? `<footer class="ho-hf">${escHtml(opts.footer.trim())}</footer>` : "";

  return `<!DOCTYPE html>
<html lang="ko">
<head>
<meta charset="utf-8">
<title>${escHtml(doc.meta.title)} - 유인물</title>
<style>
${runtimeCss}
body{margin:0;padding:28px;font-family:"Pretendard","Malgun Gothic",sans-serif;background:#f4f4f6;color:#1f2328}
.ho-wrap{max-width:960px;margin:0 auto;background:#fff;padding:28px 32px;border-radius:8px;box-shadow:0 2px 12px rgb(0 0 0 / .08)}
.ho-title{margin:0 0 18px;font-size:22px;border-bottom:2px solid #e5e7eb;padding-bottom:10px}
.ho-hf{font-size:12px;color:#6b7280;margin:8px 0}
.ho-card{margin-bottom:22px;padding-bottom:18px;border-bottom:1px solid #e5e7eb;break-inside:avoid}
.ho-num{font-size:12px;font-weight:700;color:#4f46e5;margin-bottom:8px}
.ho-body{display:flex;gap:20px;align-items:flex-start}
.ho-notesBelow .ho-body{flex-direction:column}
.ho-slide{position:relative;overflow:hidden;border:1px solid #d1d5db;background:#fff;flex:none}
.ho-note-col{flex:1;min-width:0;font-size:13px;line-height:1.6}
.ho-notes-empty{color:#9ca3af;margin:0}
.ho-notes-text{margin:0}
.ho-lines i{display:block;height:28px;border-bottom:1px solid #cbd5e1}
.slide-render .sf-slide{visibility:visible!important;opacity:1!important;transform:none!important}
.slide-render .sf-el.sf-pending,.slide-render .sf-el.sf-gone{visibility:visible}
@media print{body{padding:0;background:#fff}.ho-wrap{box-shadow:none;padding:12mm}}
</style>
</head>
<body>
<main class="ho-wrap">
  ${header}
  <h1 class="ho-title">${escHtml(doc.meta.title)}</h1>
  ${items}
  ${footer}
</main>
</body>
</html>`;
}

/** 편집 보호 비밀번호용 SHA-256 hex 해시 */
export async function hashPassword(pw: string): Promise<string> {
  const bytes = new TextEncoder().encode(pw);
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

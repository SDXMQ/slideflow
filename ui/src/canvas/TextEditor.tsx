import { useCallback, useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { registerPendingEdit } from "../editor/pending.ts";
import { EditorContent, useEditor as useTiptap, type Editor, type JSONContent } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import { Color, FontFamily, FontSize, TextStyle } from "@tiptap/extension-text-style";
import TextAlign from "@tiptap/extension-text-align";
import { editor } from "../editor/store.ts";
import type { Element, Run, TextContent } from "../model.ts";
import { editorBaseStyle, fallbackRunOf, fromDoc, runMarks, setActiveRichText, toDoc } from "./richText.ts";
import { SfTypography } from "./typography.ts";
import { proofingAttrs, useProofing } from "../editor/proofing.ts";

/** 두 번 클릭으로 편집을 열 때 커서를 둘 화면 좌표 (다음에 열리는 그 요소의 편집기가 한 번 쓴다) */
let caretAt: { id: string; x: number; y: number; t: number } | null = null;

type PmMarks = NonNullable<Editor["state"]["storedMarks"]>;

function marksFromRun(ed: Editor, r: Run): PmMarks {
  return runMarks(r).flatMap((m) => {
    const type = ed.schema.marks[m.type];
    return type ? [type.create(m.attrs)] : [];
  });
}

function fontSizeFromMarks(marks: PmMarks | null | undefined): number | null {
  const ts = marks?.find((m) => m.type.name === "textStyle");
  const raw = ts?.attrs?.fontSize;
  const sz = typeof raw === "string" ? parseFloat(raw) : typeof raw === "number" ? raw : NaN;
  return Number.isFinite(sz) && sz > 0 ? sz : null;
}

function activeMarksOf(ed: Editor): PmMarks | null {
  const { state } = ed;
  if (state.storedMarks?.length) return state.storedMarks;
  const { from, to, empty, $from } = state.selection;
  if (!empty) {
    let found: PmMarks | null = null;
    state.doc.nodesBetween(from, to, (node) => {
      if (found) return false;
      if (node.isText && node.marks.length) found = node.marks;
    });
    if (found) return found;
  }
  const at = $from.marks();
  return at.length ? at : null;
}

/** 텍스트 요소를 편집 모드로 열고, 누른 자리(화면 좌표)에 커서를 둔다 */
export function editTextAt(id: string, clientX: number, clientY: number) {
  caretAt = { id, x: clientX, y: clientY, t: performance.now() };
  editor().setEditingText(id);
}

/**
 * 텍스트 편집 모드 (DESIGN §10): 편집 중인 박스에만 Tiptap 을 붙인다.
 * - 편집 중 Ctrl+Z/Y 는 Tiptap 내부 히스토리만 쓴다 (전역 단축키는 contentEditable 에서 동작하지 않음).
 * - 끝날 때(Esc, 편집 영역·리본·팝업 밖 클릭, 다른 요소/슬라이드로 이동) 바뀐 경우에만 setTextContent 1회 커밋.
 * - 리본의 글꼴·단락 명령은 편집 중이면 richText.ts 를 통해 선택 영역에 적용된다.
 */
export function TextEditor({ element }: { element: Element }) {
  const content = element.content as { type: "text" } & TextContent;
  const [vAlign, setVAlign] = useState(content.verticalAlign);
  const vAlignRef = useRef(vAlign);
  vAlignRef.current = vAlign;
  const rootRef = useRef<HTMLDivElement>(null);
  const [inherited, setInherited] = useState<CSSProperties>({});

  // 빈 문단에 쓸 서식: 크기 정보가 있는 첫 런 우선
  const fallback: Run = fallbackRunOf(content);
  const fallbackRef = useRef(fallback);
  fallbackRef.current = fallback;
  const [activeSize, setActiveSize] = useState<number | null>(() => fallback.size ?? null);
  useEffect(() => {
    setActiveSize(fallbackRef.current.size ?? null);
  }, [element.id]);

  // 비교 기준도 같은 변환을 거친 모양으로 (키 순서·빈 문단 차이로 헛커밋하지 않게)
  // 문단 밖 상자 설정(여백·자동 맞춤·텍스트 방향·다단)은 Tiptap 이 모르니 따로 들고 있다가 붙인다
  type BoxExtras = Pick<TextContent, "inset" | "autofit" | "direction" | "columns" | "columnGap">;
  const pickExtras = (t: TextContent): BoxExtras => ({
    ...(t.inset && { inset: t.inset }),
    ...(t.autofit && t.autofit !== "none" && { autofit: t.autofit }),
    ...(t.direction && t.direction !== "horizontal" && { direction: t.direction }),
    ...(t.columns && t.columns >= 2 && { columns: t.columns }),
    ...(t.columns && t.columns >= 2 && t.columnGap !== undefined && { columnGap: t.columnGap }),
  });
  const [extras, setExtras] = useState<BoxExtras>(() => pickExtras(content));
  const extrasRef = useRef<BoxExtras>(extras);
  extrasRef.current = extras;
  const withExtras = (t: TextContent): TextContent => ({ ...t, ...extrasRef.current });
  const originalJson = useRef(JSON.stringify(withExtras(fromDoc(toDoc(content), content.verticalAlign, fallback))));
  /** 마지막으로 바뀐 Tiptap 문서 (언마운트 때 인스턴스가 먼저 정리돼도 커밋할 수 있게) */
  const latest = useRef<JSONContent | null>(null);
  const lastMarksRef = useRef<PmMarks | null>(null);
  useEffect(() => {
    lastMarksRef.current = null;
  }, [element.id]);

  const syncMarks = useCallback((ed: Editor) => {
    const current = activeMarksOf(ed);
    if (current?.length) {
      lastMarksRef.current = current;
      const sz = fontSizeFromMarks(current);
      if (sz) setActiveSize(sz);
      return;
    }
    // 한글 IME 조합 중에는 storedMarks 를 건드리면 조합이 끊어지므로 건드리지 않는다
    if (ed.view.composing) return;
    const { state } = ed;
    const { selection } = state;
    if (selection.$from.parent.content.size > 0) {
      lastMarksRef.current = [];
      return;
    }
    if (selection.empty && selection.$from.parent.isTextblock && selection.$from.parent.content.size === 0 && !state.storedMarks?.length) {
      const restore = lastMarksRef.current === null ? marksFromRun(ed, fallbackRef.current) : lastMarksRef.current;
      if (restore.length) {
        ed.view.dispatch(state.tr.setStoredMarks(restore));
        const sz = fontSizeFromMarks(restore);
        if (sz) setActiveSize(sz);
      }
    }
  }, []);

  const tiptap = useTiptap({
    extensions: [
      StarterKit.configure({
        heading: false,
        blockquote: false,
        codeBlock: false,
        code: false,
        horizontalRule: false,
        trailingNode: false,
        dropcursor: false,
        link: { openOnClick: false, autolink: false },
      }),
      TextStyle,
      Color,
      FontSize,
      FontFamily,
      SfTypography,
      TextAlign.configure({ types: ["paragraph"], alignments: ["left", "center", "right", "justify"] }),
    ],
    content: toDoc(content),
    immediatelyRender: true,
    onUpdate: ({ editor: ed }) => {
      latest.current = ed.getJSON();
      syncMarks(ed);
    },
    onSelectionUpdate: ({ editor: ed }) => {
      syncMarks(ed);
    },
    // 맞춤법 검사: 검토 탭 설정을 따른다 (함수라서 설정을 바꾸면 다음 갱신 때 반영)
    editorProps: { attributes: () => ({ class: "rt-editor sf-text-body", ...proofingAttrs() }) },
  });

  const current = (): TextContent => withExtras(fromDoc(tiptap.getJSON(), vAlignRef.current, fallback));

  // 편집 중에 맞춤법 설정을 바꾸면 바로 속성을 다시 계산한다
  useEffect(() => useProofing.subscribe(() => !tiptap.isDestroyed && tiptap.view.setProps({})), [tiptap]);

  // 리본이 선택 영역에 서식을 적용할 수 있게 등록
  useEffect(() => {
    setActiveRichText({
      editor: tiptap,
      content: current,
      replace: (t) => {
        const { from, to } = tiptap.state.selection;
        vAlignRef.current = t.verticalAlign;
        const nextExtras = pickExtras(t);
        extrasRef.current = nextExtras;
        setExtras(nextExtras);
        setVAlign(t.verticalAlign);
        tiptap.commands.setContent(toDoc(t));
        latest.current = tiptap.getJSON();
        const max = tiptap.state.doc.content.size;
        tiptap.commands.setTextSelection({ from: Math.min(from, max), to: Math.min(to, max) });
        tiptap.commands.focus();
      },
    });
    // 개발 모드(StrictMode)는 효과를 두 번 돌리므로 쓴 뒤에 지운다. 오래된 요청은 무시
    const at = caretAt?.id === element.id && performance.now() - caretAt.t < 1000 ? caretAt : null;
    let raf = 0;
    if (at) {
      // 두 번 클릭: 편집기가 제자리에 그려진 뒤 누른 자리에 커서 (글 밖이면 끝으로)
      tiptap.commands.focus("end");
      syncMarks(tiptap);
      raf = requestAnimationFrame(() => {
        if (tiptap.isDestroyed) return;
        caretAt = null;
        const pos = tiptap.view.posAtCoords({ left: at.x, top: at.y });
        if (pos) tiptap.chain().setTextSelection(pos.pos).focus().run();
        syncMarks(tiptap);
      });
    } else {
      tiptap.commands.focus("end");
      tiptap.commands.selectAll();
      syncMarks(tiptap);
    }
    return () => {
      cancelAnimationFrame(raf);
      setActiveRichText(null);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tiptap]);

  // 바뀌었으면 1회 커밋. 끝날 때(언마운트)와, 저장·쇼 시작·닫기 전(flushPendingEdits)에 부른다.
  const commit = () => {
    if (!latest.current) return;
    const next = withExtras(fromDoc(latest.current, vAlignRef.current, fallback));
    const json = JSON.stringify(next);
    if (json === originalJson.current) return;
    originalJson.current = json;
    return editor().apply({ type: "setTextContent", elementId: element.id, content: next });
  };
  const commitRef = useRef(commit);
  commitRef.current = commit;
  useEffect(() => {
    const unregister = registerPendingEdit(() => commitRef.current());
    return () => {
      unregister();
      void commitRef.current();
    };
  }, []);

  // 편집 영역·리본·팝업·미니 도구 모음·글꼴 목록 밖을 누르면 편집 종료
  // (미니 도구 모음에서 글꼴·크기를 바꿔도 편집이 이어지고 고른 글자에만 적용된다)
  useEffect(() => {
    const onDown = (e: PointerEvent) => {
      const t = e.target as HTMLElement | null;
      if (!t || rootRef.current?.contains(t) || t.closest(".ribbon, .popover, .tabbar, .mini-toolbar, .fp-list")) return;
      editor().setEditingText(null);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, []);

  // 렌더본(숨겨진 원래 캔버스 요소)의 글꼴·색·안쪽 여백을 이어받아 같은 자리에 보이게
  useLayoutEffect(() => {
    const src =
      document.querySelector<HTMLElement>(`.canvas-stage .slide-render [data-el-id="${CSS.escape(element.id)}"]`) ??
      document.querySelector<HTMLElement>(`[data-el-id="${CSS.escape(element.id)}"]`);
    if (!src) return;
    const cs = getComputedStyle(src);
    setInherited({
      fontFamily: cs.fontFamily,
      color: cs.color,
      fontSize: cs.fontSize,
      padding: cs.padding,
    });
  }, [element.id]);

  const f = element.frame;
  const baseStyle = editorBaseStyle(content, activeSize);
  const dir = extras.direction ?? "horizontal";
  const cols = extras.columns ?? 1;
  const rotTf = f.rotation ? `rotate(${f.rotation}deg)` : "";
  const extraTf = dir === "rotate270" ? `${rotTf ? `${rotTf} ` : ""}rotate(180deg)` : rotTf || undefined;
  const dirStyle: CSSProperties =
    dir === "vertical"
      ? { writingMode: "vertical-rl", textOrientation: "upright" }
      : dir === "rotate90"
        ? { writingMode: "vertical-rl", textOrientation: "mixed" }
        : dir === "rotate270"
          ? { writingMode: "vertical-lr" }
          : {};
  const colVars = (cols >= 2 ? { "--sf-cols": String(cols), "--sf-col-gap": `${extras.columnGap ?? 24}px` } : {}) as CSSProperties;
  const style: CSSProperties = {
    ...inherited,
    ...baseStyle,
    ...dirStyle,
    ...colVars,
    left: f.x,
    top: f.y,
    width: f.w,
    // 상자를 글에 맞춤: 편집하면서 바로 늘고 줄게 (끝나면 캔버스가 frame 높이를 맞춘다)
    height: extras.autofit === "resize" ? "auto" : f.h,
    ...(extras.inset && { padding: `${extras.inset.top}px ${extras.inset.right}px ${extras.inset.bottom}px ${extras.inset.left}px` }),
    transform: extraTf,
    justifyContent: vAlign === "top" ? "flex-start" : vAlign === "bottom" ? "flex-end" : "center",
  };
  const isHeading = element.placeholder?.kind === "title" || element.placeholder?.kind === "subtitle";

  return (
    <div
      ref={rootRef}
      className={`text-editor${isHeading ? " is-heading" : ""}`}
      data-cols={cols >= 2 ? cols : undefined}
      style={style}
      onPointerDown={(e) => e.stopPropagation()}
      onKeyDown={(e) => {
        // 저장(Ctrl+S)·쇼(F5)는 전역 단축키로 보낸다. 나머지 키는 편집기 몫이다.
        if (!passToGlobal(e)) e.stopPropagation();
        if (e.key === "Escape") {
          e.preventDefault();
          editor().setEditingText(null);
        }
      }}
    >
      <EditorContent editor={tiptap} />
    </div>
  );
}

/** 텍스트 편집 중에도 전역 단축키로 보내는 키 (editor/shortcuts.ts 가 먼저 편집 내용을 커밋한다) */
export function passToGlobal(e: { key: string; ctrlKey: boolean; metaKey: boolean }): boolean {
  const k = e.key.toLowerCase();
  return e.key === "F5" || ((e.ctrlKey || e.metaKey) && (k === "s" || k === "o" || k === "n"));
}

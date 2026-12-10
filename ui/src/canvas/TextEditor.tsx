import { useEffect, useRef, useState, type CSSProperties } from "react";
import { editor } from "../editor/store.ts";
import type { Element, Paragraph, TextContent } from "../model.ts";

/**
 * 임시 텍스트 편집기 (M1b 의 Tiptap 편집 모드 전까지).
 * 문단 = 줄. 각 줄은 원래 같은 위치 문단의 첫 런 서식을 이어받는다.
 * Esc/바깥 클릭으로 끝나면 바뀐 경우에만 setTextContent 1회 커밋 (DESIGN §10).
 */
export function TextEditor({ element }: { element: Element }) {
  const content = element.content as { type: "text" } & TextContent;
  const original = content.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
  const [value, setValue] = useState(original);
  const ref = useRef<HTMLTextAreaElement>(null);
  const done = useRef(false);

  useEffect(() => {
    const ta = ref.current;
    if (!ta) return;
    ta.focus();
    ta.select();
  }, []);

  const commit = async (text: string) => {
    if (done.current) return;
    done.current = true;
    editor().setEditingText(null);
    if (text === original) return;
    const lines = text.split("\n");
    const paragraphs: Paragraph[] = lines.map((line, i) => {
      const src = content.paragraphs[Math.min(i, content.paragraphs.length - 1)];
      const base = src?.runs[0] ?? { text: "" };
      return { align: src?.align ?? "left", list: src?.list, runs: [{ ...base, text: line }] };
    });
    await editor().apply({
      type: "setTextContent",
      elementId: element.id,
      content: { paragraphs, verticalAlign: content.verticalAlign },
    });
  };

  const first = content.paragraphs[0];
  const run = first?.runs[0];
  const f = element.frame;
  const style: CSSProperties = {
    left: f.x,
    top: f.y,
    width: f.w,
    height: f.h,
    transform: f.rotation ? `rotate(${f.rotation}deg)` : undefined,
    fontSize: run?.size ?? 32,
    fontWeight: run?.bold ? 700 : undefined,
    fontStyle: run?.italic ? "italic" : undefined,
    fontFamily: run?.font ? `'${run.font}', Pretendard, sans-serif` : undefined,
    color: run?.color ?? "#111827",
    textAlign: first?.align ?? "left",
  };

  return (
    <textarea
      ref={ref}
      className="text-editor"
      style={style}
      value={value}
      onChange={(e) => setValue(e.target.value)}
      onPointerDown={(e) => e.stopPropagation()}
      onBlur={() => commit(value)}
      onKeyDown={(e) => {
        e.stopPropagation();
        if (e.key === "Escape") commit(value);
      }}
    />
  );
}

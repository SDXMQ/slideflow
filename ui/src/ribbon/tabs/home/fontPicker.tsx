import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { createPortal } from "react-dom";
import { fontOptions, groupSystemFonts, systemFonts, WEB_FONTS, type SystemFont } from "../../../design/fonts.ts";
import { ensureFontLinks } from "../../../design/themes.ts";

/**
 * 홈 탭 글꼴 고르기. 브라우저 datalist 는 입력된 글자(지금 글꼴 이름)로 목록을 걸러
 * 한 줄만 보이므로, 직접 목록을 띄운다: 문서·테마 글꼴, 무료 웹 글꼴, PC 글꼴 전부.
 * 열 때는 전체 목록, 글자를 치면 그 글자로 찾는다. 목록에 없는 이름도 Enter 로 쓸 수 있다.
 * 목록은 body 로 띄운다: 미니 도구 모음처럼 transform(배율) 이 걸린 조상 안에서는
 * position: fixed 가 화면이 아니라 그 조상을 기준으로 잡혀 엉뚱한 곳에 뜬다.
 */
const LIST_W = 280;
const LIST_MAX_H = 420;
const MARGIN = 4;

/** 입력 칸 아래(자리가 없으면 위)에 화면 안으로 들어오게 */
function listPosition(anchor: { left: number; top: number; bottom: number }, view: { width: number; height: number }): CSSProperties {
  const left = Math.max(MARGIN, Math.min(anchor.left, view.width - LIST_W - MARGIN));
  const below = view.height - anchor.bottom - 2 - MARGIN;
  const above = anchor.top - 2 - MARGIN;
  if (below >= Math.min(LIST_MAX_H, 200) || below >= above) {
    return { left, top: anchor.bottom + 2, maxHeight: Math.max(120, Math.min(LIST_MAX_H, below)) };
  }
  return { left, bottom: view.height - anchor.top + 2, maxHeight: Math.min(LIST_MAX_H, above) };
}

export function FontPicker({ value, disabled, width, onPick }: { value: string; disabled?: boolean; width: number; onPick: (family: string) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [pc, setPc] = useState<SystemFont[]>([]);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    ensureFontLinks(WEB_FONTS.map((w) => ({ family: w.family, cssUrl: w.cssUrl, fallback: [] })));
    void systemFonts().then(setPc);
    const close = (e: PointerEvent) => {
      if (!boxRef.current?.contains(e.target as Node) && !listRef.current?.contains(e.target as Node)) setOpen(false);
    };
    window.addEventListener("pointerdown", close, true);
    return () => window.removeEventListener("pointerdown", close, true);
  }, [open]);
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => setRect(boxRef.current?.getBoundingClientRect() ?? null);
    place();
    // 창 크기·스크롤이 바뀌면 다시 맞춘다 (목록 안 스크롤은 제외)
    const onScroll = (e: Event) => {
      if (!listRef.current?.contains(e.target as Node)) place();
    };
    window.addEventListener("resize", place);
    window.addEventListener("scroll", onScroll, true);
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", onScroll, true);
    };
  }, [open]);

  const groups = useMemo(() => {
    if (!open) return [];
    const opts = fontOptions();
    const seen = new Set(opts.map((o) => o.value));
    const pcItems = groupSystemFonts(pc)
      .filter((f) => !seen.has(f.family))
      .map((f) => ({ value: f.family, label: f.label !== f.family ? f.label : undefined }));
    const q = query.trim().toLowerCase();
    const hit = (o: { value: string; label?: string }) => !q || o.value.toLowerCase().includes(q) || (o.label ?? "").toLowerCase().includes(q);
    return [
      { title: "문서·무료 웹 글꼴", items: opts.filter(hit) },
      { title: pc.length ? "PC 글꼴" : "", items: pcItems.filter(hit).slice(0, 400) },
    ].filter((g) => g.items.length);
  }, [open, pc, query]);

  const pick = (family: string) => {
    // 초점을 먼저 놓는다: 텍스트 편집 중이면 적용 뒤 초점이 글 상자로 돌아간다 (richText.ts refocus)
    boxRef.current?.querySelector("input")?.blur();
    setOpen(false);
    setQuery("");
    if (family.trim()) onPick(family.trim());
  };

  return (
    <div className="fp" ref={boxRef} style={{ width }}>
      <input
        className="rb-select fp-input"
        disabled={disabled}
        title="글꼴"
        value={open ? query : value}
        placeholder={open ? value : undefined}
        onFocus={() => setOpen(true)}
        onClick={() => setOpen(true)}
        onChange={(e) => setQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            pick(query || value);
          } else if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <button type="button" className="fp-btn" disabled={disabled} tabIndex={-1} onClick={() => setOpen((o) => !o)} aria-label="글꼴 목록">
        <ChevronDown size={12} />
      </button>
      {open &&
        rect &&
        createPortal(
        <div className="fp-list" ref={listRef} style={listPosition(rect, { width: window.innerWidth, height: window.innerHeight })}>
          {groups.length === 0 && <div className="fp-empty">"{query}" 글꼴이 목록에 없습니다. Enter 로 그 이름을 씁니다.</div>}
          {groups.map((g) => (
            <div key={g.title}>
              {g.title && <div className="font-group">{g.title}</div>}
              {g.items.map((o) => (
                <button key={o.value} type="button" className={`fp-item${o.value === value ? " is-on" : ""}`} onClick={() => pick(o.value)}>
                  <span style={{ fontFamily: o.value.startsWith("var(") ? undefined : `'${o.value}'` }}>{o.value}</span>
                  {o.label && <small>{o.label}</small>}
                </button>
              ))}
            </div>
          ))}
        </div>,
          document.body,
        )}
    </div>
  );
}

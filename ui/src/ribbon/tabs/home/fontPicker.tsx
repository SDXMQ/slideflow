import { ChevronDown } from "lucide-react";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { fontOptions, groupSystemFonts, systemFonts, WEB_FONTS, type SystemFont } from "../../../design/fonts.ts";
import { ensureFontLinks } from "../../../design/themes.ts";

/**
 * 홈 탭 글꼴 고르기. 브라우저 datalist 는 입력된 글자(지금 글꼴 이름)로 목록을 걸러
 * 한 줄만 보이므로, 직접 목록을 띄운다: 문서·테마 글꼴, 무료 웹 글꼴, PC 글꼴 전부.
 * 열 때는 전체 목록, 글자를 치면 그 글자로 찾는다. 목록에 없는 이름도 Enter 로 쓸 수 있다.
 */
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
    if (open) setRect(boxRef.current?.getBoundingClientRect() ?? null);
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
          if (e.key === "Enter") pick(query || value);
          else if (e.key === "Escape") {
            setOpen(false);
            setQuery("");
            (e.target as HTMLInputElement).blur();
          }
        }}
      />
      <button type="button" className="fp-btn" disabled={disabled} tabIndex={-1} onClick={() => setOpen((o) => !o)} aria-label="글꼴 목록">
        <ChevronDown size={12} />
      </button>
      {open && rect && (
        <div className="fp-list" ref={listRef} style={{ left: rect.left, top: rect.bottom + 2 }}>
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
        </div>
      )}
    </div>
  );
}

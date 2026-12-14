import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ChevronRight, Search, type LucideIcon } from "lucide-react";
import { MenuItem, MenuSeparator } from "../ribbon/components.tsx";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  hint?: string;
  separator?: boolean;
  /** 켜짐 표시 (눈금선 등) */
  checked?: boolean;
  /** 하위 메뉴 (마우스를 올리면 오른쪽에 펼침) */
  children?: ContextMenuItem[];
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

/** 화면 밖으로 나가지 않게 메뉴를 안쪽으로 당긴다 */
function keepInView(el: HTMLElement | null) {
  if (!el) return;
  const r = el.getBoundingClientRect();
  if (r.right > window.innerWidth - 4) el.style.left = `${Math.max(4, r.left - (r.right - window.innerWidth + 4))}px`;
  if (r.bottom > window.innerHeight - 4) el.style.top = `${Math.max(4, r.top - (r.bottom - window.innerHeight + 4))}px`;
}

/** 검색어로 재귀 평탄화 필터링 */
function filterMenuItems(items: ContextMenuItem[], q: string, prefix = ""): ContextMenuItem[] {
  const out: ContextMenuItem[] = [];
  for (const it of items) {
    if (it.separator) continue;
    const match = it.label.toLowerCase().includes(q);
    if (it.children?.length) {
      const subPrefix = prefix ? `${prefix} › ${it.label}` : it.label;
      out.push(...filterMenuItems(it.children, q, subPrefix));
    } else if (match) {
      out.push({
        ...it,
        hint: prefix ? (it.hint ? `${prefix} (${it.hint})` : prefix) : it.hint,
      });
    }
  }
  return out;
}

function Items({ items, onClose, menuRef }: { items: ContextMenuItem[]; onClose: () => void; menuRef: React.RefObject<HTMLDivElement | null> }) {
  const [open, setOpen] = useState<{ i: number; rect: DOMRect } | null>(null);
  return (
    <>
      {items.map((it, i) =>
        it.separator ? (
          <MenuSeparator key={i} />
        ) : it.children ? (
          <div
            key={i}
            className={`cm-sub${open?.i === i ? " is-open" : ""}`}
            onPointerEnter={(e) => setOpen({ i, rect: e.currentTarget.getBoundingClientRect() })}
            onPointerLeave={(e) => {
              // 하위 메뉴로 옮겨 가는 중이면 닫지 않는다
              const to = e.relatedTarget as Node | null;
              if (to && (to as HTMLElement).closest?.(".cm-sub-menu")) return;
              setOpen((o) => (o?.i === i ? null : o));
            }}
          >
            <button
              type="button"
              className="menu-item"
              disabled={it.disabled || !it.children.length}
              onClick={(e) => setOpen({ i, rect: e.currentTarget.getBoundingClientRect() })}
            >
              <span className="menu-icon">{it.icon && <it.icon size={16} strokeWidth={1.6} />}</span>
              <span className="menu-label">{it.label}</span>
              <ChevronRight className="menu-hint" size={14} />
            </button>
            {open?.i === i && !it.disabled && it.children.length > 0 && (
              <SubMenu items={it.children} anchor={open.rect} onClose={onClose} onLeave={() => setOpen(null)} parentRef={menuRef} />
            )}
          </div>
        ) : (
          <div key={i} className="cm-item" onPointerEnter={() => setOpen(null)}>
            <MenuItem
              icon={it.icon}
              label={it.label}
              hint={it.hint}
              checked={it.checked}
              disabled={it.disabled}
              onClick={() => {
                onClose();
                it.onClick?.();
              }}
            />
          </div>
        ),
      )}
    </>
  );
}

function SubMenu({
  items,
  anchor,
  onClose,
  onLeave,
  parentRef,
}: {
  items: ContextMenuItem[];
  anchor: DOMRect;
  onClose: () => void;
  onLeave: () => void;
  parentRef: React.RefObject<HTMLDivElement | null>;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    // 오른쪽에 자리가 없으면 왼쪽에 편다
    if (anchor.right + r.width > window.innerWidth - 4) el.style.left = `${Math.max(4, anchor.left - r.width)}px`;
    keepInView(el);
  }, [anchor]);
  return createPortal(
    <div
      ref={ref}
      className="popover context-menu cm-sub-menu"
      style={{ left: anchor.right - 2, top: anchor.top - 4 }}
      onPointerLeave={(e) => {
        const to = e.relatedTarget as Node | null;
        if (to && parentRef.current?.contains(to)) return;
        onLeave();
      }}
    >
      <Items items={items} onClose={onClose} menuRef={ref} />
    </div>,
    document.body,
  );
}

/** 오른쪽 클릭 메뉴 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  const norm = query.trim().toLowerCase();
  const visibleItems = useMemo(() => (norm ? filterMenuItems(items, norm) : items), [items, norm]);

  useEffect(() => {
    const down = (e: PointerEvent) => {
      const t = e.target as HTMLElement;
      if (ref.current?.contains(t) || t.closest?.(".cm-sub-menu")) return;
      onClose();
    };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  useLayoutEffect(() => keepInView(ref.current), [x, y, visibleItems]);
  return createPortal(
    <div ref={ref} className="popover context-menu" style={{ left: x, top: y }} onContextMenu={(e) => e.preventDefault()}>
      <div className="cm-search" onPointerDown={(e) => e.stopPropagation()}>
        <Search size={13} strokeWidth={1.8} />
        <input
          type="text"
          value={query}
          placeholder="메뉴 검색…"
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Escape") return;
            e.stopPropagation();
            if (e.key === "Enter" && norm) {
              const first = visibleItems.find((it) => !it.disabled && it.onClick);
              if (first?.onClick) {
                e.preventDefault();
                onClose();
                first.onClick();
              }
            }
          }}
        />
      </div>
      {norm && visibleItems.length === 0 ? (
        <div className="cm-empty">일치하는 메뉴가 없습니다</div>
      ) : (
        <Items items={visibleItems} onClose={onClose} menuRef={ref} />
      )}
    </div>,
    document.body,
  );
}

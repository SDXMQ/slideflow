import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { LucideIcon } from "lucide-react";
import { MenuItem, MenuSeparator } from "../ribbon/components.tsx";

export interface ContextMenuItem {
  label: string;
  icon?: LucideIcon;
  onClick?: () => void;
  disabled?: boolean;
  hint?: string;
  separator?: boolean;
}

export interface ContextMenuState {
  x: number;
  y: number;
  items: ContextMenuItem[];
}

/** 오른쪽 클릭 메뉴 */
export function ContextMenu({ x, y, items, onClose }: ContextMenuState & { onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const down = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && onClose();
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("keydown", key);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("keydown", key);
    };
  }, [onClose]);
  return createPortal(
    <div ref={ref} className="popover context-menu" style={{ left: x, top: y }}>
      {items.map((it, i) =>
        it.separator ? (
          <MenuSeparator key={i} />
        ) : (
          <MenuItem
            key={i}
            icon={it.icon}
            label={it.label}
            hint={it.hint}
            disabled={it.disabled}
            onClick={() => {
              onClose();
              it.onClick?.();
            }}
          />
        ),
      )}
    </div>,
    document.body,
  );
}

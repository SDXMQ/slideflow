import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { ChevronDown, type LucideIcon } from "lucide-react";
import { useIsFrontend } from "../editor/mode.ts";
import { useEditor } from "../editor/store.ts";
import { resolveColor, tokensOf, tokenVar } from "../editor/tokens.ts";

/**
 * 리본 공용 컴포넌트. 탭 파일은 이것들로 그룹/버튼을 조립한다.
 *
 * <RibbonGroup label="클립보드">
 *   <RibbonButton size="large" icon={ClipboardPaste} label="붙여넣기" onClick={...} />
 *   <RibbonStack>
 *     <RibbonButton icon={Scissors} label="잘라내기" onClick={...} />
 *     ...
 *   </RibbonStack>
 * </RibbonGroup>
 *
 * 프론트엔드 모드에서만 보일 그룹은 `<RibbonGroup label="…" frontend>`, 버튼 하나는 `<FrontendOnly>…</FrontendOnly>` (editor/mode.ts).
 */

export function RibbonGroup({ label, children, frontend }: { label: string; children: ReactNode; frontend?: boolean }) {
  const isFrontend = useIsFrontend();
  if (frontend && !isFrontend) return null;
  return (
    <div className="rb-group">
      <div className="rb-group-body">{children}</div>
      <div className="rb-group-label">{label}</div>
    </div>
  );
}

/** 작은 버튼/컨트롤을 세로로 최대 3줄 쌓는다 */
export function RibbonStack({ children }: { children: ReactNode }) {
  return <div className="rb-stack">{children}</div>;
}

/** 작은 컨트롤을 가로로 붙인다 (서식 버튼 줄 등) */
export function RibbonRow({ children }: { children: ReactNode }) {
  return <div className="rb-row">{children}</div>;
}

export interface RibbonButtonProps {
  icon?: LucideIcon;
  label: string;
  /** large: 아이콘 위·이름 아래 (높이 전체). small: 아이콘+이름 한 줄. icon: 아이콘만 */
  size?: "large" | "small" | "icon";
  onClick?: () => void;
  disabled?: boolean;
  /** 토글 상태 (굵게 등) */
  active?: boolean;
  /** 툴팁. 없으면 label */
  title?: string;
  /** 아이콘 아래 색 막대 (글꼴 색 등) */
  colorBar?: string;
}

export function RibbonButton({ icon: Icon, label, size = "small", onClick, disabled, active, title, colorBar }: RibbonButtonProps) {
  return (
    <button
      type="button"
      className={`rb-btn rb-${size}${active ? " is-active" : ""}`}
      onClick={onClick}
      disabled={disabled}
      title={title ?? label}
      aria-pressed={active}
    >
      {Icon && (
        <span className="rb-icon">
          <Icon size={size === "large" ? 26 : 16} strokeWidth={1.6} />
          {colorBar && <span className="rb-colorbar" style={{ background: colorBar }} />}
        </span>
      )}
      {size !== "icon" && <span className="rb-label">{label}</span>}
    </button>
  );
}

/** 버튼 아래에 붙는 팝오버 (포털, 바깥 클릭/ESC로 닫힘) */
export function Popover({
  anchor,
  open,
  onClose,
  children,
  align = "left",
}: {
  anchor: HTMLElement | null;
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  align?: "left" | "right";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!open || !anchor) return;
    const r = anchor.getBoundingClientRect();
    const style: CSSProperties = { top: r.bottom + 2 };
    if (align === "right") style.right = window.innerWidth - r.right;
    else style.left = r.left;
    setPos(style);
  }, [open, anchor, align]);

  // 화면 밖으로 나가면 안쪽으로 당긴다
  useLayoutEffect(() => {
    const el = ref.current;
    if (!open || !el) return;
    const r = el.getBoundingClientRect();
    if (r.right > window.innerWidth - 4) el.style.left = `${Math.max(4, window.innerWidth - r.width - 4)}px`;
    if (r.bottom > window.innerHeight - 4) el.style.maxHeight = `${window.innerHeight - r.top - 8}px`;
  }, [open, pos]);

  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current?.contains(t) || anchor?.contains(t)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("pointerdown", onDown, true);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("pointerdown", onDown, true);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, anchor, onClose]);

  if (!open) return null;
  return createPortal(
    <div ref={ref} className="popover" style={pos}>
      {children}
    </div>,
    document.body,
  );
}

/**
 * 드롭다운 버튼. children 은 함수로 주면 close 를 받는다.
 * split 이면 왼쪽(아이콘) 클릭은 onClick, 화살표는 메뉴.
 */
export function RibbonDropdown({
  icon: Icon,
  label,
  size = "small",
  disabled,
  split,
  onClick,
  title,
  colorBar,
  active,
  children,
}: Omit<RibbonButtonProps, "onClick"> & {
  split?: boolean;
  onClick?: () => void;
  children: ReactNode | ((close: () => void) => ReactNode);
}) {
  const [open, setOpen] = useState(false);
  const anchorRef = useRef<HTMLDivElement>(null);
  const close = () => setOpen(false);
  const toggle = () => setOpen((o) => !o);
  const iconSize = size === "large" ? 26 : 16;

  return (
    <div ref={anchorRef} className={`rb-dd rb-${size}${split ? " is-split" : ""}${active ? " is-active" : ""}`}>
      <button
        type="button"
        className="rb-btn rb-dd-main"
        disabled={disabled}
        title={title ?? label}
        onClick={split ? onClick : toggle}
      >
        {Icon && (
          <span className="rb-icon">
            <Icon size={iconSize} strokeWidth={1.6} />
            {colorBar && <span className="rb-colorbar" style={{ background: colorBar }} />}
          </span>
        )}
        {size !== "icon" && <span className="rb-label">{label}</span>}
        {!split && <ChevronDown className="rb-caret" size={12} />}
      </button>
      {split && (
        <button type="button" className="rb-btn rb-dd-arrow" disabled={disabled} onClick={toggle} title={`${label} 옵션`}>
          <ChevronDown size={12} />
        </button>
      )}
      <Popover anchor={anchorRef.current} open={open} onClose={close}>
        {typeof children === "function" ? children(close) : children}
      </Popover>
    </div>
  );
}

export function MenuItem({
  icon: Icon,
  label,
  onClick,
  disabled,
  checked,
  hint,
}: {
  icon?: LucideIcon;
  label: string;
  onClick?: () => void;
  disabled?: boolean;
  checked?: boolean;
  hint?: string;
}) {
  return (
    <button type="button" className={`menu-item${checked ? " is-checked" : ""}`} onClick={onClick} disabled={disabled}>
      <span className="menu-icon">{Icon && <Icon size={16} strokeWidth={1.6} />}</span>
      <span className="menu-label">{label}</span>
      {hint && <span className="menu-hint">{hint}</span>}
    </button>
  );
}

export const MenuSeparator = () => <div className="menu-sep" />;
export const MenuHeader = ({ children }: { children: ReactNode }) => <div className="menu-header">{children}</div>;

/** 리본용 콤보박스 (글꼴, 크기 등). editable 이면 직접 입력 가능 */
export function RibbonSelect({
  value,
  options,
  onChange,
  width = 120,
  title,
  disabled,
  editable,
}: {
  value: string;
  options: { value: string; label?: string }[];
  onChange: (v: string) => void;
  width?: number;
  title?: string;
  disabled?: boolean;
  editable?: boolean;
}) {
  const listId = useRef(`rbsel-${Math.random().toString(36).slice(2)}`).current;
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  /** Enter·목록 선택으로 이미 적용했으면 이어지는 blur 에서 또 적용하지 않는다 */
  const committed = useRef(false);

  if (editable) {
    // 초점을 먼저 놓고 적용한다: 텍스트 편집 중이면 적용 후 초점이 글 상자로 돌아가고,
    // 칸에 남은 초점 때문에 이어 치는 키(Enter 등)가 선택한 글자를 지우지 않는다.
    const commit = (input: HTMLInputElement, v: string) => {
      committed.current = true;
      input.blur();
      committed.current = false;
      onChange(v);
    };
    return (
      <>
        <input
          className="rb-select"
          style={{ width }}
          list={listId}
          value={draft}
          title={title}
          disabled={disabled}
          onChange={(e) => {
            setDraft(e.target.value);
            // 목록에서 고른 경우만 바로 적용 (치는 중에 "12" → "120" 처럼 중간 값이 적용되지 않게)
            const native = e.nativeEvent as InputEvent;
            const picked = native.inputType === "insertReplacementText" || native.inputType === undefined;
            if (picked && options.some((o) => o.value === e.target.value)) commit(e.currentTarget, e.target.value);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit(e.currentTarget, draft);
            } else if (e.key === "Escape") {
              setDraft(value);
              committed.current = true;
              e.currentTarget.blur();
              committed.current = false;
            }
          }}
          onBlur={() => {
            if (!committed.current && draft !== value) onChange(draft);
          }}
        />
        <datalist id={listId}>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </datalist>
      </>
    );
  }
  return (
    <select className="rb-select" style={{ width }} value={value} title={title} disabled={disabled} onChange={(e) => onChange(e.target.value)}>
      {!options.some((o) => o.value === value) && <option value={value}>{value}</option>}
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label ?? o.value}
        </option>
      ))}
    </select>
  );
}

/** 숫자 입력 (길이·지연 시간 등). 확정(Enter/blur) 시에만 onCommit */
export function RibbonNumber({
  label,
  value,
  onCommit,
  min,
  max,
  step = 1,
  suffix,
  width = 64,
  disabled,
}: {
  label?: string;
  value: number;
  onCommit: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
  suffix?: string;
  width?: number;
  disabled?: boolean;
}) {
  const [draft, setDraft] = useState(String(value));
  useEffect(() => setDraft(String(value)), [value]);
  const commit = () => {
    let v = Number(draft);
    if (!Number.isFinite(v)) return setDraft(String(value));
    if (min !== undefined) v = Math.max(min, v);
    if (max !== undefined) v = Math.min(max, v);
    if (v !== value) onCommit(v);
    else setDraft(String(value));
  };
  return (
    <label className="rb-number">
      {label && <span>{label}</span>}
      <input
        type="number"
        style={{ width }}
        value={draft}
        min={min}
        max={max}
        step={step}
        disabled={disabled}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={(e) => e.key === "Enter" && commit()}
        onBlur={commit}
      />
      {suffix && <span>{suffix}</span>}
    </label>
  );
}

/** 갤러리 (테마·전환·애니메이션·도형 등). 리본 안에 한 줄로 보이고 펼치기 가능 */
export function RibbonGallery<T>({
  items,
  render,
  selected,
  onPick,
  itemWidth = 64,
  itemHeight = 60,
  visibleRows = 1,
  label = "자세히",
}: {
  items: T[];
  render: (item: T) => ReactNode;
  selected?: (item: T) => boolean;
  onPick: (item: T) => void;
  itemWidth?: number;
  itemHeight?: number;
  visibleRows?: number;
  label?: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const cell = (item: T, i: number, close?: () => void) => (
    <button
      key={i}
      type="button"
      className={`gal-item${selected?.(item) ? " is-selected" : ""}`}
      style={{ width: itemWidth, height: itemHeight }}
      onClick={() => {
        onPick(item);
        close?.();
      }}
    >
      {render(item)}
    </button>
  );
  return (
    <div ref={ref} className="rb-gallery" style={{ height: itemHeight * visibleRows + 4 }}>
      <div className="gal-strip">{items.map((it, i) => cell(it, i))}</div>
      <button type="button" className="gal-more" title={label} onClick={() => setOpen((o) => !o)}>
        <ChevronDown size={12} />
      </button>
      <Popover anchor={ref.current} open={open} onClose={() => setOpen(false)}>
        <div className="gal-grid">{items.map((it, i) => cell(it, i, () => setOpen(false)))}</div>
      </Popover>
    </div>
  );
}

/** 색 팔레트 (테마 색 + 표준 색). onPick(null) = 색 없음 */
export const STANDARD_COLORS = [
  "#c00000", "#ff0000", "#ffc000", "#ffff00", "#92d050",
  "#00b050", "#00b0f0", "#0070c0", "#002060", "#7030a0",
];
export const GRAY_COLORS = ["#ffffff", "#f2f2f2", "#d9d9d9", "#a6a6a6", "#7f7f7f", "#404040", "#262626", "#000000"];

export function ColorPalette({
  themeColors = [],
  onPick,
  allowNone,
  noneLabel = "색 없음",
}: {
  themeColors?: string[];
  onPick: (c: string | null) => void;
  allowNone?: boolean;
  noneLabel?: string;
}) {
  const sw = (c: string) => (
    <button key={c} type="button" className="swatch" style={{ background: c }} title={c} onClick={() => onPick(c)} />
  );
  // 디자인 토큰 (프론트엔드 모드에서 만든 색 변수): 고르면 var(--이름) 이 들어가 토큰 값을 따라간다
  const tokens = useEditor((s) => s.doc?.tokens);
  const colorTokens = tokensOf({ tokens }, "color");
  return (
    <div className="palette">
      {colorTokens.length > 0 && (
        <>
          <MenuHeader>토큰</MenuHeader>
          <div className="swatches">
            {colorTokens.map((t) => (
              <button key={t.name} type="button" className="swatch" style={{ background: t.value }} title={`${t.name} (${t.value})`} onClick={() => onPick(tokenVar(t.name))} />
            ))}
          </div>
        </>
      )}
      {themeColors.length > 0 && (
        <>
          <MenuHeader>테마 색</MenuHeader>
          <div className="swatches">{themeColors.map(sw)}</div>
        </>
      )}
      <MenuHeader>회색조</MenuHeader>
      <div className="swatches">{GRAY_COLORS.map(sw)}</div>
      <MenuHeader>표준 색</MenuHeader>
      <div className="swatches">{STANDARD_COLORS.map(sw)}</div>
      {allowNone && <MenuItem label={noneLabel} onClick={() => onPick(null)} />}
      <label className="menu-item">
        <span className="menu-icon" />
        <span className="menu-label">다른 색…</span>
        <input type="color" className="color-input" onChange={(e) => onPick(e.target.value)} />
      </label>
    </div>
  );
}

/** 아이콘 + 색 막대 + 팔레트 드롭다운 (글꼴 색, 채우기 색 등) */
export function ColorDropdown({
  icon,
  label,
  color,
  onPick,
  themeColors,
  allowNone,
  noneLabel,
  disabled,
  size = "icon",
}: {
  icon: LucideIcon;
  label: string;
  color: string;
  onPick: (c: string | null) => void;
  themeColors?: string[];
  allowNone?: boolean;
  noneLabel?: string;
  disabled?: boolean;
  size?: "small" | "icon" | "large";
}) {
  const tokens = useEditor((s) => s.doc?.tokens);
  return (
    <RibbonDropdown icon={icon} label={label} size={size} colorBar={resolveColor({ tokens }, color)} disabled={disabled} split onClick={() => onPick(color)}>
      {(close) => (
        <ColorPalette
          themeColors={themeColors}
          allowNone={allowNone}
          noneLabel={noneLabel}
          onPick={(c) => {
            onPick(c);
            close();
          }}
        />
      )}
    </RibbonDropdown>
  );
}

/** 그룹 안 세로 구분선 */
export const RibbonSeparator = () => <div className="rb-sep" />;

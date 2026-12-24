import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, ChevronLeft, ChevronRight, ChevronUp } from "lucide-react";
import { isVisibleIn } from "../editor/mode.ts";
import { useEditor } from "../editor/store.ts";
import { ribbonTabs } from "../ribbon/registry.ts";
import { closeBackstage, openBackstage, useBackstage } from "./backstage.ts";

/** 탭 바 + 리본 본문. 탭 목록은 ribbon/tabs/*.tsx 에서 자동 등록 */
export function Ribbon() {
  const active = useEditor((s) => s.activeTab);
  const setActiveTab = useEditor((s) => s.setActiveTab);
  // 선택 상태로 보이는 상황별 탭을 다시 판단하도록 구독
  useEditor((s) => s.selection);
  useEditor((s) => s.view);
  const mode = useEditor((s) => s.mode);
  const [collapsed, setCollapsed] = useState(false);
  const backstage = useBackstage((s) => s.open);
  const setBackstage = (id: string | null) => (id ? openBackstage(id) : closeBackstage());

  const tabs = ribbonTabs.filter((t) => isVisibleIn(mode, t.level) && (!t.visible || t.visible()));
  const current = tabs.find((t) => t.id === active && !t.backstage) ?? tabs.find((t) => !t.backstage);
  const bs = ribbonTabs.find((t) => t.id === backstage);

  return (
    <>
      <nav className="tabbar" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            className={`tab${t.backstage ? " tab-file" : ""}${t.visible ? " tab-context" : ""}${current?.id === t.id ? " is-active" : ""}`}
            aria-selected={current?.id === t.id}
            onClick={() => {
              if (t.backstage) setBackstage(t.id);
              else {
                setActiveTab(t.id);
                setCollapsed(false);
              }
            }}
            onDoubleClick={() => !t.backstage && setCollapsed((c) => !c)}
          >
            {t.label}
          </button>
        ))}
        <span className="tabbar-spacer" />
        <button type="button" className="tab-collapse" title={collapsed ? "리본 펼치기" : "리본 접기"} onClick={() => setCollapsed((c) => !c)}>
          {collapsed ? <ChevronDown size={14} /> : <ChevronUp size={14} />}
        </button>
      </nav>
      {!collapsed && current && (
        <RibbonStrip key={current.id}>
          <current.Component />
        </RibbonStrip>
      )}
      {bs && (
        <div className="backstage">
          <BackstageHost onClose={() => setBackstage(null)} Comp={bs.Component as React.ComponentType<{ onClose: () => void }>} />
        </div>
      )}
    </>
  );
}

/** 리본 본문: 창이 좁아 다 안 들어가면 양 끝 화살표나 휠로 옆으로 넘긴다 */
function RibbonStrip({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  const [more, setMore] = useState({ left: false, right: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const left = el.scrollLeft > 1;
      const right = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
      setMore((m) => (m.left === left && m.right === right ? m : { left, right }));
    };
    const onWheel = (e: WheelEvent) => {
      // 리본 위에 뜬 메뉴·갤러리 안의 휠은 그대로 둔다
      if (e.deltaX || el.scrollWidth <= el.clientWidth || (e.target as Element).closest(".popover")) return;
      e.preventDefault();
      el.scrollLeft += e.deltaY;
    };
    update();
    const size = new ResizeObserver(update);
    size.observe(el);
    // 선택에 따라 그룹이 늘거나 줄 때
    const dom = new MutationObserver(update);
    dom.observe(el, { childList: true, subtree: true });
    el.addEventListener("scroll", update);
    el.addEventListener("wheel", onWheel, { passive: false });
    return () => {
      size.disconnect();
      dom.disconnect();
      el.removeEventListener("scroll", update);
      el.removeEventListener("wheel", onWheel);
    };
  }, []);

  const page = (dir: 1 | -1) => ref.current?.scrollBy({ left: dir * ref.current.clientWidth * 0.7, behavior: "smooth" });
  return (
    <div className="ribbon-wrap">
      <div ref={ref} className="ribbon" role="tabpanel">
        {children}
      </div>
      {more.left && (
        <button type="button" className="ribbon-more is-left" title="리본 왼쪽 보기" onClick={() => page(-1)}>
          <ChevronLeft size={16} />
        </button>
      )}
      {more.right && (
        <button type="button" className="ribbon-more is-right" title="리본 오른쪽 더 보기" onClick={() => page(1)}>
          <ChevronRight size={16} />
        </button>
      )}
    </div>
  );
}

function BackstageHost({ Comp, onClose }: { Comp: React.ComponentType<{ onClose: () => void }>; onClose: () => void }) {
  return <Comp onClose={onClose} />;
}

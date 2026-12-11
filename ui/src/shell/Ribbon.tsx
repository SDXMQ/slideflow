import { useState } from "react";
import { ChevronUp, ChevronDown } from "lucide-react";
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
        <div className="ribbon" role="tabpanel">
          <current.Component />
        </div>
      )}
      {bs && (
        <div className="backstage">
          <BackstageHost onClose={() => setBackstage(null)} Comp={bs.Component as React.ComponentType<{ onClose: () => void }>} />
        </div>
      )}
    </>
  );
}

function BackstageHost({ Comp, onClose }: { Comp: React.ComponentType<{ onClose: () => void }>; onClose: () => void }) {
  return <Comp onClose={onClose} />;
}

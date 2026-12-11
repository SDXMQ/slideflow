import { Copy, EyeOff, Image, LayoutTemplate, PencilLine, Plus, SquareDashed, Trash2, Type, Heading, X } from "lucide-react";
import type { PlaceholderKind } from "../../model.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import { placeholderElement, placeholderName } from "../../editor/layouts.ts";
import { insertLayout, renameLayout } from "../../shell/MasterPanel.tsx";
import { MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

const KINDS: { kind: PlaceholderKind; icon: typeof Type }[] = [
  { kind: "title", icon: Heading },
  { kind: "subtitle", icon: Type },
  { kind: "body", icon: LayoutTemplate },
  { kind: "picture", icon: Image },
];

async function insertPlaceholder(kind: PlaceholderKind) {
  const s = editor();
  const layout = s.doc?.layouts?.find((l) => l.id === s.currentSlideId);
  if (!s.doc || !layout) return;
  const before = new Set(layout.elements.map((e) => e.id));
  const element = placeholderElement(kind, layout, s.doc.meta.size);
  if (!(await s.apply({ type: "insertElement", slideId: layout.id, element }))) return;
  const added = editor()
    .doc?.layouts?.find((l) => l.id === layout.id)
    ?.elements.find((e) => !before.has(e.id));
  if (added) editor().setSelection([added.id]);
}

/** 슬라이드 마스터 탭 (마스터 보기에서만): 레이아웃 삽입·삭제·이름, 개체 틀, 배경 그래픽 숨기기 */
function MasterTab() {
  const layouts = useEditor((s) => s.doc?.layouts ?? []);
  const cur = useCurrentSlide();
  const isMaster = !!cur && layouts[0]?.id === cur.id;
  const isLayout = !!cur && !isMaster && layouts.some((l) => l.id === cur.id);

  return (
    <>
      <RibbonGroup label="마스터 편집">
        <RibbonButton size="large" icon={Plus} label="레이아웃 삽입" onClick={() => insertLayout()} />
        <RibbonStack>
          <RibbonButton icon={Copy} label="복제" disabled={!isLayout} onClick={() => cur && insertLayout(cur)} />
          <RibbonButton icon={Trash2} label="삭제" disabled={!isLayout} onClick={() => cur && editor().apply({ type: "deleteLayout", layoutId: cur.id })} />
          <RibbonButton icon={PencilLine} label="이름 바꾸기" disabled={!isLayout} onClick={() => cur && renameLayout(cur)} />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="마스터 레이아웃">
        <RibbonDropdown size="large" icon={SquareDashed} label="개체 틀 삽입" disabled={!isLayout}>
          {(close) => (
            <>
              {KINDS.map(({ kind, icon }) => (
                <MenuItem
                  key={kind}
                  icon={icon}
                  label={placeholderName(kind)}
                  onClick={() => {
                    close();
                    void insertPlaceholder(kind);
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
        <RibbonStack>
          <RibbonButton
            icon={EyeOff}
            label="배경 그래픽 숨기기"
            title="이 레이아웃에서 마스터의 개체(로고 등)를 숨깁니다"
            disabled={!isLayout}
            active={!!cur?.hideMaster}
            onClick={() => cur && editor().apply({ type: "setSlideLayout", slideId: cur.id, layout: null, hideMaster: !cur.hideMaster })}
          />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="닫기">
        <RibbonButton size="large" icon={X} label="마스터 보기 닫기" onClick={() => editor().setView("normal")} />
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = {
  id: "master",
  label: "슬라이드 마스터",
  order: 5,
  Component: MasterTab,
  visible: () => editor().view === "master",
};
export default tab;

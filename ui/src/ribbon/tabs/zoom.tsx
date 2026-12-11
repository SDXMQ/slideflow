import { CornerUpLeft, Layers, Ratio, Rows3 } from "lucide-react";
import { selectedObject, useSelectedObject } from "../../editor/objects.ts";
import { sectionRanges } from "../../editor/sections.ts";
import { editor, useEditor } from "../../editor/store.ts";
import { editZoom, resetZoomSize } from "../../editor/zoom.ts";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 상황별 탭 "확대/축소": 확대/축소 개체 하나를 고르면 보인다 */
function ZoomTab() {
  const el = useSelectedObject("zoom");
  const doc = useEditor((s) => s.doc);
  if (!el || !doc) return null;
  const z = el.content;
  const index = doc.slides.findIndex((s) => s.id === z.slideId);
  const startsSection = sectionRanges(doc).some((r) => r.start === index && index >= 0);
  const label = index < 0 ? "없는 슬라이드" : `슬라이드 ${index + 1}`;
  return (
    <>
      <RibbonGroup label="확대/축소 옵션">
        <RibbonButton
          size="large"
          icon={CornerUpLeft}
          label="확대/축소로 돌아가기"
          active={z.returnToZoom}
          title="다 보면 이 슬라이드로 돌아옵니다. 끄면 확대해 간 슬라이드에서 이어서 진행합니다"
          onClick={() => void editZoom(el.id, { returnToZoom: !z.returnToZoom })}
        />
        <RibbonStack>
          <RibbonButton
            icon={Rows3}
            label="구역 전체 보기"
            active={!!z.section}
            disabled={!startsSection}
            title={startsSection ? "구역 끝까지 보여 준 뒤 돌아옵니다" : "대상이 구역의 첫 슬라이드일 때만 쓸 수 있습니다"}
            onClick={() => void editZoom(el.id, { section: !z.section })}
          />
          <RibbonDropdown icon={Layers} label={`대상: ${label}`} title="확대해 갈 슬라이드 바꾸기">
            {(close) => (
              <>
                <MenuHeader>확대해 갈 슬라이드</MenuHeader>
                {doc.slides.map((s, i) =>
                  s.hidden || s.id === editor().currentSlideId ? null : (
                    <MenuItem
                      key={s.id}
                      label={`슬라이드 ${i + 1}`}
                      checked={s.id === z.slideId}
                      onClick={() => {
                        close();
                        void editZoom(el.id, { slideId: s.id, section: z.section && sectionRanges(doc).some((r) => r.start === i) });
                      }}
                    />
                  ),
                )}
              </>
            )}
          </RibbonDropdown>
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label="크기">
        <RibbonButton size="large" icon={Ratio} label="슬라이드 비율로" title="가로 세로 비율을 슬라이드와 같게 맞춥니다" onClick={() => void resetZoomSize(el.id)} />
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = {
  id: "zoom",
  label: "확대/축소",
  order: 100,
  Component: ZoomTab,
  visible: () => selectedObject("zoom") !== null,
};
export default tab;

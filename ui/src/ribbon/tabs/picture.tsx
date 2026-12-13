import { Accessibility, Crop, Maximize, Minimize, Ratio, RotateCcw, Shapes } from "lucide-react";
import { useSelectedObject } from "../../editor/objects.ts";
import { editor, useEditor } from "../../editor/store.ts";
import { PictureAdjustGroup } from "../pictureAdjust.tsx";
import { cropToAspect, fitPicture, resetPicture, selectedImage, setPictureMask, useCrop, visibleCrop } from "../../editor/picture.ts";
import { LINE_SHAPES } from "../../shapes/catalog.ts";
import { ShapeGallery } from "../insert/shapes.tsx";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 가로 세로 비율 (이름, 너비/높이) */
const ASPECTS: { group: string; items: [string, number][] }[] = [
  { group: "정사각형", items: [["1:1", 1]] },
  {
    group: "세로",
    items: [
      ["2:3", 2 / 3],
      ["3:4", 3 / 4],
      ["3:5", 3 / 5],
      ["4:5", 4 / 5],
    ],
  },
  {
    group: "가로",
    items: [
      ["3:2", 3 / 2],
      ["4:3", 4 / 3],
      ["5:3", 5 / 3],
      ["5:4", 5 / 4],
      ["16:9", 16 / 9],
      ["16:10", 16 / 10],
    ],
  },
];

/** 상황별 탭 "그림 서식": 그림 하나를 고르면 보인다 */
function PictureTab() {
  const el = useSelectedObject("image");
  const cropping = useCrop((s) => !!el && s.elementId === el.id);
  const altOpen = useEditor((s) => s.rightPane === "altText");
  if (!el) return null;
  const changed = !!visibleCrop(el.content.crop) || !!el.content.mask;

  return (
    <>
      <PictureAdjustGroup />
      <RibbonGroup label="접근성">
        <RibbonButton
          size="large"
          icon={Accessibility}
          label="대체 텍스트"
          active={altOpen}
          title="화면을 볼 수 없는 사람을 위해 그림 설명을 입력하거나 장식용으로 표시합니다"
          onClick={() => editor().toggleRightPane("altText")}
        />
      </RibbonGroup>
      <RibbonGroup label="크기">
        <RibbonButton
          size="large"
          icon={Crop}
          label="자르기"
          active={cropping}
          title="검은 핸들을 끌어 자르고, 그림을 끌어 보일 곳을 옮깁니다. Enter 로 적용"
          onClick={() => (cropping ? void useCrop.getState().finish() : useCrop.getState().start(el.id))}
        />
        <RibbonStack>
          <RibbonDropdown icon={Shapes} label="도형에 맞춰 자르기">
            {(close) => (
              <>
                <MenuItem
                  label="도형 없음 (사각형)"
                  checked={!el.content.mask}
                  onClick={() => {
                    close();
                    void setPictureMask(null);
                  }}
                />
                <MenuSeparator />
                <ShapeGallery
                  current={el.content.mask}
                  onPick={(kind) => {
                    close();
                    if (!LINE_SHAPES.has(kind)) void setPictureMask(kind);
                  }}
                />
              </>
            )}
          </RibbonDropdown>
          <RibbonDropdown icon={Ratio} label="가로 세로 비율">
            {(close) =>
              ASPECTS.map((g) => (
                <div key={g.group}>
                  <MenuHeader>{g.group}</MenuHeader>
                  {g.items.map(([name, ratio]) => (
                    <MenuItem
                      key={name}
                      label={name}
                      onClick={() => {
                        close();
                        void useCrop
                          .getState()
                          .finish()
                          .then(() => cropToAspect(ratio, selectedImage()));
                      }}
                    />
                  ))}
                </div>
              ))
            }
          </RibbonDropdown>
        </RibbonStack>
        <RibbonStack>
          <RibbonButton
            icon={Maximize}
            label="채우기"
            title="그림이 상자를 빈 곳 없이 덮도록 자릅니다"
            onClick={() =>
              void useCrop
                .getState()
                .finish()
                .then(() => fitPicture("cover", selectedImage()))
            }
          />
          <RibbonButton
            icon={Minimize}
            label="맞춤"
            title="그림 전체가 상자 안에 보이도록 맞춥니다"
            onClick={() =>
              void useCrop
                .getState()
                .finish()
                .then(() => fitPicture("contain", selectedImage()))
            }
          />
          <RibbonButton
            icon={RotateCcw}
            label="자르기 원래대로"
            disabled={!changed}
            title="자르기와 도형 모양을 없애고 원본 비율로 되돌립니다"
            onClick={() => (useCrop.getState().cancel(), void resetPicture())}
          />
        </RibbonStack>
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = {
  id: "picture",
  label: "그림 서식",
  order: 100,
  Component: PictureTab,
  visible: () => selectedImage() !== null,
};
export default tab;

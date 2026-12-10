import {
  AmbientBackgroundGroup,
  EffectPreviewGroup,
  ElementMotionGroup,
  KeyframeGroup,
  MorphTransitionGroup,
  TextEffectGroup,
  ThreeDGroup,
} from "../../effects/groups.tsx";
import type { RibbonTabDef } from "../registry.ts";

/**
 * 임시 "효과" 탭 — HTML/JS 로만 가능한 효과 모음 (ui/src/effects/).
 * 각 그룹은 독립 컴포넌트라 나중에 애니메이션/디자인 탭으로 그대로 옮길 수 있다.
 */
function EffectsTab() {
  return (
    <>
      <EffectPreviewGroup />
      <AmbientBackgroundGroup />
      <ThreeDGroup />
      <ElementMotionGroup />
      <TextEffectGroup />
      <KeyframeGroup />
      <MorphTransitionGroup />
    </>
  );
}

const tab: RibbonTabDef = { id: "effects", label: "효과", order: 65, Component: EffectsTab };
export default tab;

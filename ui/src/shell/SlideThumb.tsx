import { memo, useLayoutEffect, useRef } from "react";
import { STAGE_HEIGHT, STAGE_WIDTH } from "../stage/constants.ts";
import { SlideFlow } from "../slideshow/runtime.ts";

/** 코어가 렌더한 슬라이드 HTML 을 주어진 폭으로 축소해 보여 준다 (썸네일·여러 슬라이드 보기 공용) */
export const SlideThumb = memo(function SlideThumb({
  html,
  width,
  stageW = STAGE_WIDTH,
  stageH = STAGE_HEIGHT,
}: {
  html: string;
  width: number;
  stageW?: number;
  stageH?: number;
}) {
  const scale = width / stageW;
  const ref = useRef<HTMLDivElement>(null);
  // 넘치면 글자를 줄이는 텍스트 상자 (캔버스·쇼와 같게)
  useLayoutEffect(() => {
    if (ref.current && html.includes("data-autofit")) SlideFlow.fitText(ref.current);
  }, [html]);
  return (
    <div className="thumb-frame" style={{ width, height: stageH * scale }}>
      <div
        ref={ref}
        className="slide-render"
        style={{ width: stageW, height: stageH, transform: `scale(${scale})` }}
        dangerouslySetInnerHTML={{ __html: html }}
      />
    </div>
  );
});

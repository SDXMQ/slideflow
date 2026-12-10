import type { CSSProperties } from "react";
import { STAGE_HEIGHT, STAGE_WIDTH } from "./constants.ts";
import { useStageFit } from "./useStageFit.ts";

const VIEWPORT_PADDING = 32;

interface StageProps {
  /** 코어 render_slide_fragment 결과 (`<section class="sf-slide">…`). 코어가 이스케이프한다. */
  slideHtml?: string;
  /** 내보낸 HTML과 같은 렌더링을 위한 런타임 CSS */
  runtimeCss?: string;
}

/**
 * 1920x1080 고정 좌표계의 스테이지를 컨테이너에 맞춰 스케일한다.
 *
 * 현재는 transform: scale() 방식. DESIGN.md §7 검증(transform / zoom / CSS 변수 단위)
 * 결과가 나오면 이 컴포넌트의 적용 방식만 교체하면 된다. 배율 값은 --stage-scale
 * CSS 변수로도 노출해 두어 오버레이(선택 핸들 등)가 같은 값을 쓸 수 있게 한다.
 */
export function Stage({ slideHtml = "", runtimeCss = "" }: StageProps) {
  const { ref, fit } = useStageFit<HTMLDivElement>(STAGE_WIDTH, STAGE_HEIGHT, VIEWPORT_PADDING);

  const viewportStyle = { "--stage-scale": fit.scale } as CSSProperties;
  const stageStyle: CSSProperties = {
    width: STAGE_WIDTH,
    height: STAGE_HEIGHT,
    transform: `translate(${fit.offsetX}px, ${fit.offsetY}px) scale(${fit.scale})`,
    visibility: fit.scale > 0 ? "visible" : "hidden",
  };

  return (
    <div ref={ref} className="stage-viewport" style={viewportStyle}>
      {runtimeCss && <style>{runtimeCss}</style>}
      <div
        className="stage"
        style={stageStyle}
        data-testid="stage"
        dangerouslySetInnerHTML={{ __html: slideHtml }}
      />
      <div className="stage-info">{Math.round(fit.scale * 100)}%</div>
    </div>
  );
}

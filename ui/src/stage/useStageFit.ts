import { useLayoutEffect, useRef, useState } from "react";
import { fitStage, type StageFit } from "./fit.ts";

/**
 * ref를 단 컨테이너 크기를 ResizeObserver로 추적해 스테이지 배율을 계산한다.
 * 배율 계산만 담당하고, 실제 적용 방식(transform/zoom/CSS 변수)은 Stage가 정한다.
 */
export function useStageFit<T extends HTMLElement>(
  stageWidth: number,
  stageHeight: number,
  padding: number,
) {
  const ref = useRef<T>(null);
  const [fit, setFit] = useState<StageFit>({ scale: 0, offsetX: 0, offsetY: 0 });

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const update = () => {
      const { width, height } = el.getBoundingClientRect();
      setFit(fitStage(width, height, stageWidth, stageHeight, padding));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, [stageWidth, stageHeight, padding]);

  return { ref, fit };
}

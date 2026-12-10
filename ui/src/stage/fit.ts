export interface StageFit {
  /** 스테이지 → 화면 배율 */
  scale: number;
  /** 컨테이너 안에서 스테이지 좌상단 오프셋 (화면 px) */
  offsetX: number;
  offsetY: number;
}

/**
 * 컨테이너(화면 px) 안에 고정 크기 스테이지를 비율 유지로 맞춘다.
 * padding은 컨테이너 가장자리 여백(화면 px).
 */
export function fitStage(
  containerWidth: number,
  containerHeight: number,
  stageWidth: number,
  stageHeight: number,
  padding = 0,
): StageFit {
  const availW = Math.max(0, containerWidth - padding * 2);
  const availH = Math.max(0, containerHeight - padding * 2);
  const scale = Math.max(0, Math.min(availW / stageWidth, availH / stageHeight));
  return {
    scale,
    offsetX: (containerWidth - stageWidth * scale) / 2,
    offsetY: (containerHeight - stageHeight * scale) / 2,
  };
}

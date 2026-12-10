import type { ComponentType } from "react";

/**
 * 캔버스 레이어. ui/src/canvas/layers/ 안 파일이 `export default` 로 내보내면
 * 스테이지 위(선택 오버레이와 같은 1920x1080 좌표계, 스케일 적용됨)에 그려진다.
 *
 * 예: 그리기 탭의 펜 입력 레이어는 editor.tool 이 "pen" 일 때만 포인터를 받는다.
 */
export interface CanvasLayerProps {
  /** 화면 px / 스테이지 px. 포인터 이동량을 스테이지 좌표로 바꿀 때 나눈다 */
  scale: number;
  /** 화면 좌표 → 스테이지 좌표 변환 */
  toStage: (clientX: number, clientY: number) => { x: number; y: number };
}

export interface CanvasLayerDef {
  id: string;
  /** 클수록 위. 선택 오버레이는 100 */
  order: number;
  Component: ComponentType<CanvasLayerProps>;
}

const modules = import.meta.glob<{ default: CanvasLayerDef }>("./layers/*.tsx", { eager: true });

export const canvasLayers: CanvasLayerDef[] = Object.values(modules)
  .map((m) => m.default)
  .filter(Boolean)
  .sort((a, b) => a.order - b.order);

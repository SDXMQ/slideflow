import type { ComponentType } from "react";
import type { Frame, Id } from "../model.ts";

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
  /**
   * 지금 화면에 보이는 요소 위치·크기. 끄는 동안(이동·크기·회전)의 미리보기와 중단점 재정의를 반영하므로,
   * 요소를 따라다니는 레이어는 `element.frame` 대신 이것을 읽어야 끄는 동안 실시간으로 따라온다.
   */
  frames: Record<Id, Frame>;
  /** 스테이지 크기 (중단점 미리보기면 그 화면 크기) */
  stage: { w: number; h: number };
  /** 코어가 렌더한 슬라이드 DOM (끄는 동안 직접 고쳐 그릴 때) */
  renderRoot: () => HTMLElement | null;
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

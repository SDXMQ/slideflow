import { invoke } from "@tauri-apps/api/core";
import { useEffect, useState } from "react";
import { hasBackend } from "../ipc.ts";
import type { ShapeKind } from "../model.ts";

/**
 * 도형 이름과 분류. 모양(경로)은 코어 export/shapes.rs 가 유일한 원본이고,
 * 여기서는 갤러리에 보일 이름·순서만 정한다.
 */
export const SHAPE_GROUPS: { name: string; kinds: [ShapeKind, string][] }[] = [
  {
    name: "선",
    kinds: [
      ["line", "선"],
      ["straightLine", "대각선"],
      ["lineArrow", "화살표 선"],
      ["lineDoubleArrow", "양쪽 화살표 선"],
      ["elbowConnector", "꺾인 연결선"],
      ["elbowArrow", "꺾인 화살표 연결선"],
      ["elbowDoubleArrow", "꺾인 양쪽 화살표 연결선"],
      ["curvedConnector", "곡선 연결선"],
      ["curvedArrow", "곡선 화살표 연결선"],
      ["curvedDoubleArrow", "곡선 양쪽 화살표 연결선"],
    ],
  },
  {
    name: "사각형",
    kinds: [
      ["rect", "사각형"],
      ["roundRect", "둥근 사각형"],
      ["snip1Rect", "한쪽 모서리가 잘린 사각형"],
      ["snip2SameRect", "위쪽 모서리가 잘린 사각형"],
      ["snipRoundRect", "잘리고 둥근 사각형"],
      ["round1Rect", "한쪽 모서리가 둥근 사각형"],
      ["round2SameRect", "위쪽 모서리가 둥근 사각형"],
      ["round2DiagRect", "대각선 모서리가 둥근 사각형"],
    ],
  },
  {
    name: "기본 도형",
    kinds: [
      ["ellipse", "타원"],
      ["triangle", "삼각형"],
      ["rightTriangle", "직각 삼각형"],
      ["parallelogram", "평행사변형"],
      ["trapezoid", "사다리꼴"],
      ["diamond", "마름모"],
      ["pentagon", "오각형"],
      ["hexagon", "육각형"],
      ["heptagon", "칠각형"],
      ["octagon", "팔각형"],
      ["decagon", "십각형"],
      ["dodecagon", "십이각형"],
      ["pie", "부채꼴"],
      ["chord", "현"],
      ["teardrop", "눈물 방울"],
      ["frame", "액자"],
      ["halfFrame", "반쪽 액자"],
      ["corner", "L 도형"],
      ["diagStripe", "대각선 줄무늬"],
      ["plus", "십자형"],
      ["plaque", "명판"],
      ["can", "원통"],
      ["cube", "정육면체"],
      ["bevel", "빗면"],
      ["donut", "도넛"],
      ["noSmoking", "금지 표시"],
      ["blockArc", "막힌 원호"],
      ["foldedCorner", "모서리가 접힌 도형"],
      ["smileyFace", "웃는 얼굴"],
      ["heart", "하트"],
      ["lightningBolt", "번개"],
      ["sun", "해"],
      ["moon", "달"],
      ["cloud", "구름"],
      ["arc", "원호"],
      ["bracketPair", "대괄호 쌍"],
      ["bracePair", "중괄호 쌍"],
      ["leftBracket", "왼쪽 대괄호"],
      ["rightBracket", "오른쪽 대괄호"],
      ["leftBrace", "왼쪽 중괄호"],
      ["rightBrace", "오른쪽 중괄호"],
    ],
  },
  {
    name: "블록 화살표",
    kinds: [
      ["arrowRight", "오른쪽 화살표"],
      ["arrowLeft", "왼쪽 화살표"],
      ["arrowUp", "위쪽 화살표"],
      ["arrowDown", "아래쪽 화살표"],
      ["leftRightArrow", "왼쪽/오른쪽 화살표"],
      ["upDownArrow", "위쪽/아래쪽 화살표"],
      ["quadArrow", "네방향 화살표"],
      ["leftRightUpArrow", "세방향 화살표"],
      ["bentArrow", "굽은 화살표"],
      ["uturnArrow", "U자형 화살표"],
      ["leftUpArrow", "왼쪽/위쪽 화살표"],
      ["bentUpArrow", "위로 굽은 화살표"],
      ["curvedRightArrow", "오른쪽으로 굽은 화살표"],
      ["curvedLeftArrow", "왼쪽으로 굽은 화살표"],
      ["curvedUpArrow", "위로 굽은 곡선 화살표"],
      ["curvedDownArrow", "아래로 굽은 곡선 화살표"],
      ["stripedRightArrow", "줄무늬 오른쪽 화살표"],
      ["notchedRightArrow", "톱니 모양 오른쪽 화살표"],
      ["homePlate", "오각형 화살표"],
      ["chevron", "갈매기형"],
      ["rightArrowCallout", "오른쪽 화살표 설명선"],
      ["downArrowCallout", "아래쪽 화살표 설명선"],
      ["leftArrowCallout", "왼쪽 화살표 설명선"],
      ["upArrowCallout", "위쪽 화살표 설명선"],
      ["leftRightArrowCallout", "왼쪽/오른쪽 화살표 설명선"],
      ["quadArrowCallout", "네방향 화살표 설명선"],
      ["circularArrow", "원형 화살표"],
    ],
  },
  {
    name: "수식 도형",
    kinds: [
      ["mathPlus", "더하기 기호"],
      ["mathMinus", "빼기 기호"],
      ["mathMultiply", "곱하기 기호"],
      ["mathDivide", "나누기 기호"],
      ["mathEqual", "등호"],
      ["mathNotEqual", "같지 않음 기호"],
    ],
  },
  {
    name: "순서도",
    kinds: [
      ["flowProcess", "처리"],
      ["flowAlternateProcess", "대체 처리"],
      ["flowDecision", "판단"],
      ["flowData", "데이터"],
      ["flowPredefined", "미리 정의된 처리"],
      ["flowInternalStorage", "내부 저장소"],
      ["flowDocument", "문서"],
      ["flowMultidocument", "여러 문서"],
      ["flowTerminator", "시작/끝"],
      ["flowPreparation", "준비"],
      ["flowManualInput", "수동 입력"],
      ["flowManualOperation", "수동 연산"],
      ["flowConnector", "연결자"],
      ["flowOffpage", "페이지 연결자"],
      ["flowCard", "카드"],
      ["flowPunchedTape", "천공 테이프"],
      ["flowSummingJunction", "합류 지점"],
      ["flowOr", "또는"],
      ["flowCollate", "대조"],
      ["flowSort", "정렬"],
      ["flowExtract", "추출"],
      ["flowMerge", "병합"],
      ["flowStoredData", "저장 데이터"],
      ["flowDelay", "지연"],
      ["flowSequentialAccess", "순차 액세스 저장소"],
      ["magneticDisk", "자기 디스크"],
      ["flowDirectAccess", "직접 액세스 저장소"],
      ["flowDisplay", "표시"],
    ],
  },
  {
    name: "별 및 현수막",
    kinds: [
      ["explosion1", "폭발 1"],
      ["explosion2", "폭발 2"],
      ["star4", "꼭짓점 4개 별"],
      ["star5", "꼭짓점 5개 별"],
      ["star6", "꼭짓점 6개 별"],
      ["star7", "꼭짓점 7개 별"],
      ["star8", "꼭짓점 8개 별"],
      ["star10", "꼭짓점 10개 별"],
      ["star12", "꼭짓점 12개 별"],
      ["star16", "꼭짓점 16개 별"],
      ["star24", "꼭짓점 24개 별"],
      ["star32", "꼭짓점 32개 별"],
      ["ribbonDown", "아래쪽 리본"],
      ["ribbonUp", "위쪽 리본"],
      ["ellipseRibbonDown", "아래로 굽은 리본"],
      ["ellipseRibbonUp", "위로 굽은 리본"],
      ["verticalScroll", "세로 두루마리"],
      ["horizontalScroll", "가로 두루마리"],
      ["wave", "물결"],
      ["doubleWave", "이중 물결"],
    ],
  },
  {
    name: "설명선",
    kinds: [
      ["wedgeRectCallout", "사각형 설명선"],
      ["wedgeRoundRectCallout", "둥근 사각형 설명선"],
      ["wedgeEllipseCallout", "타원 설명선"],
      ["cloudCallout", "생각 풍선"],
      ["speechBubble", "말풍선"],
      ["lineCallout1", "선 설명선 1"],
      ["lineCallout2", "선 설명선 2"],
      ["lineCallout3", "선 설명선 3"],
      ["accentCallout1", "강조선 설명선 1"],
      ["accentCallout2", "강조선 설명선 2"],
      ["accentCallout3", "강조선 설명선 3"],
    ],
  },
  {
    name: "실행 단추",
    kinds: [
      ["actionBack", "뒤로 또는 이전"],
      ["actionForward", "앞으로 또는 다음"],
      ["actionBeginning", "처음"],
      ["actionEnd", "끝"],
      ["actionHome", "홈"],
      ["actionInfo", "정보"],
      ["actionReturn", "돌아가기"],
      ["actionMovie", "동영상"],
      ["actionDocument", "문서"],
      ["actionSound", "소리"],
      ["actionHelp", "도움말"],
      ["actionBlank", "빈 단추"],
    ],
  },
];

const NAMES = new Map(SHAPE_GROUPS.flatMap((g) => g.kinds));
export const shapeName = (k: ShapeKind) => NAMES.get(k) ?? "도형";

/** 테두리만 그리는 도형 (선·괄호·원호): 넣을 때 선 색으로 그린다 */
export const LINE_SHAPES = new Set<ShapeKind>([
  ...SHAPE_GROUPS[0].kinds.map(([k]) => k),
  "arc",
  "bracketPair",
  "bracePair",
  "leftBracket",
  "rightBracket",
  "leftBrace",
  "rightBrace",
]);

/** 사각형·타원 (조절값 없음): CSS 로 그리고 모서리 반경을 쓴다 */
export const CSS_SHAPES = new Set<ShapeKind>(["rect", "ellipse"]);

// ---------- 코어 기하 (IPC) ----------

export interface ShapePart {
  d: string;
  /** fill: 채우는 면, line: 선만, head: 선 끝 화살촉 */
  k: "fill" | "line" | "head";
}

/** 조절 핸들 (요소 px 좌표, 뒤집기 반영). export/shapes.rs Handle 과 같은 모양 */
export type AdjHandle =
  | { t: "L"; i: number; a: [number, number]; b: [number, number]; min: number; max: number }
  | { t: "Xy"; ix: number; iy: number; o: [number, number]; sx: number; sy: number; min: [number, number]; max: [number, number] }
  | { t: "A"; i: number; c: [number, number]; rx: number; ry: number };

export interface ShapeGeom {
  parts: ShapePart[];
  h: AdjHandle[];
  /** 지금 조절값 (빠진 값은 기본값) */
  v: number[];
}

export function shapeGeom(kind: ShapeKind, adjust: number[], flipH: boolean, flipV: boolean, w: number, h: number): Promise<ShapeGeom> {
  return invoke<ShapeGeom>("shape_geom", { kind, adjust, flipH, flipV, w, h });
}

/** 조절점을 끄는 동안 쓰는 도형 SVG (문서는 그대로, 조절값만 바꿔 그린 것) */
export function shapePreviewSvg(elementId: string, adjust: number[]): Promise<string> {
  return invoke<string>("shape_preview_svg", { elementId, adjust });
}

/**
 * 렌더된 도형 SVG 의 경로를 새 SVG 의 경로로 바꾼다 (채우기·그라디언트·그림 정의는 그대로).
 * 경로 수가 같으면 `d`·`transform` 만 옮기고, 다르면 그리기 묶음을 통째로 바꾼다. 바꿨으면 true.
 */
export function patchShapeSvg(host: Element, markup: string): boolean {
  const tpl = document.createElement("template");
  tpl.innerHTML = markup;
  const next = tpl.content.querySelector("svg");
  const curG = host.querySelector(":scope > g");
  const nextG = next?.querySelector(":scope > g");
  if (!curG || !nextG) return false;
  const cur = curG.querySelectorAll("path");
  const nxt = nextG.querySelectorAll("path");
  if (cur.length !== nxt.length) {
    curG.replaceChildren(...Array.from(nextG.childNodes));
    return true;
  }
  nxt.forEach((p, i) => {
    for (const a of ["d", "transform"]) {
      const v = p.getAttribute(a);
      if (v === null) cur[i].removeAttribute(a);
      else if (cur[i].getAttribute(a) !== v) cur[i].setAttribute(a, v);
    }
  });
  return true;
}

let catalog: Promise<Map<ShapeKind, ShapePart[]>> | null = null;

/** 갤러리 미리보기 경로 (40×40). 앱 밖(브라우저 개발 서버)에서는 비어 있다 */
export function useShapeCatalog(): Map<ShapeKind, ShapePart[]> | null {
  const [m, setM] = useState<Map<ShapeKind, ShapePart[]> | null>(null);
  useEffect(() => {
    if (!hasBackend) return;
    catalog ??= invoke<{ kind: ShapeKind; parts: ShapePart[] }[]>("shape_catalog", { size: 40 }).then((list) => new Map(list.map((x) => [x.kind, x.parts])));
    let live = true;
    catalog.then((v) => live && setM(v)).catch(() => {});
    return () => {
      live = false;
    };
  }, []);
  return m;
}

/** 한 값이 각도(도)인지: A 핸들이 가리키는 값 */
export function angleIndexes(g: ShapeGeom): Set<number> {
  return new Set(g.h.flatMap((h) => (h.t === "A" ? [h.i] : [])));
}

/** 값의 허용 범위 (핸들에서). 각도는 -360~360 */
export function valueRange(g: ShapeGeom, i: number): [number, number] {
  for (const h of g.h) {
    if (h.t === "L" && h.i === i) return [h.min, h.max];
    if (h.t === "Xy" && h.ix === i) return [h.min[0], h.max[0]];
    if (h.t === "Xy" && h.iy === i) return [h.min[1], h.max[1]];
  }
  return [-360, 360];
}

/** 핸들 위치 (요소 px 좌표) */
export function handlePos(h: AdjHandle, v: number[]): [number, number] {
  if (h.t === "L") {
    const t = h.max === h.min ? 0 : (v[h.i] - h.min) / (h.max - h.min);
    const k = Math.min(1, Math.max(0, t));
    return [h.a[0] + (h.b[0] - h.a[0]) * k, h.a[1] + (h.b[1] - h.a[1]) * k];
  }
  if (h.t === "Xy") return [h.o[0] + v[h.ix] * h.sx, h.o[1] + v[h.iy] * h.sy];
  const r = (v[h.i] * Math.PI) / 180;
  return [h.c[0] + h.rx * Math.cos(r), h.c[1] + h.ry * Math.sin(r)];
}

const clamp = (x: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, x));
const r4 = (x: number) => Math.round(x * 10000) / 10000;

/** 포인터(요소 px 좌표)를 끌어 바뀐 값들 */
export function dragValues(h: AdjHandle, v: number[], p: [number, number]): number[] {
  const out = [...v];
  if (h.t === "L") {
    const dx = h.b[0] - h.a[0];
    const dy = h.b[1] - h.a[1];
    const len2 = dx * dx + dy * dy || 1;
    const t = clamp(((p[0] - h.a[0]) * dx + (p[1] - h.a[1]) * dy) / len2, 0, 1);
    out[h.i] = r4(h.min + (h.max - h.min) * t);
  } else if (h.t === "Xy") {
    out[h.ix] = r4(clamp((p[0] - h.o[0]) / (h.sx || 1), h.min[0], h.max[0]));
    out[h.iy] = r4(clamp((p[1] - h.o[1]) / (h.sy || 1), h.min[1], h.max[1]));
  } else {
    let deg = (Math.atan2((p[1] - h.c[1]) / (h.ry || 1), (p[0] - h.c[0]) / (h.rx || 1)) * 180) / Math.PI;
    if (deg < 0) deg += 360;
    out[h.i] = Math.round(deg * 10) / 10;
  }
  return out;
}

import type { Background, Command, Element, Frame, Id, Slide, Theme } from "../model.ts";

export interface DesignSuggestion {
  id: string;
  title: string;
  description: string;
  /** 미니 썸네일 미리보기용 상자 (0..1 정규화 좌표) */
  previewBoxes: { x: number; y: number; w: number; h: number; kind: "text" | "visual" | "accent" }[];
  previewBg: Background;
  buildCommands: (slide: Slide, size: { width: number; height: number }, theme: Theme) => Command[];
}

function classifyElements(slide: Slide): { texts: Element[]; visuals: Element[] } {
  const texts: Element[] = [];
  const visuals: Element[] = [];
  for (const el of slide.elements) {
    if (el.hidden) continue;
    if (el.content.type === "text") texts.push(el);
    else if (["image", "video", "chart", "diagram", "table", "model3d", "shape", "icon"].includes(el.content.type)) {
      visuals.push(el);
    }
  }
  return { texts, visuals };
}

function cloneWithColor(el: Element, color: string): Command | null {
  if (el.content.type !== "text") return null;
  const { type: _t, ...rest } = structuredClone(el.content);
  for (const p of rest.paragraphs) {
    for (const r of p.runs) r.color = color;
  }
  return { type: "setTextContent", elementId: el.id, content: rest };
}

function stackFrames(els: Element[], x: number, y: number, w: number, totalH: number, gap = 24): [Id, Frame][] {
  if (els.length === 0) return [];
  const eachH = Math.max(80, Math.round((totalH - gap * (els.length - 1)) / els.length));
  return els.map((el, i) => [
    el.id,
    { x: Math.round(x), y: Math.round(y + i * (eachH + gap)), w: Math.round(w), h: eachH, rotation: 0 },
  ]);
}

function gridFrames(els: Element[], x: number, y: number, w: number, h: number, cols: number, gap = 24): [Id, Frame][] {
  if (els.length === 0) return [];
  const rows = Math.ceil(els.length / cols);
  const cw = Math.round((w - gap * (cols - 1)) / cols);
  const ch = Math.round((h - gap * (rows - 1)) / rows);
  return els.map((el, i) => {
    const c = i % cols;
    const r = Math.floor(i / cols);
    return [el.id, { x: Math.round(x + c * (cw + gap)), y: Math.round(y + r * (ch + gap)), w: Math.max(80, cw), h: Math.max(80, ch), rotation: 0 }];
  });
}

/** 현재 슬라이드 구성과 테마를 바탕으로 맞춤형 디자인 제안 5~6종을 생성한다 */
export function buildDesignSuggestions(
  slide: Slide | null | undefined,
  size: { width: number; height: number },
  theme: Theme,
): DesignSuggestion[] {
  if (!slide) return [];
  const { width: W, height: H } = size;
  const ink = theme.colors[0] ?? "#111827";
  const accent = theme.colors[1] ?? "#2563eb";
  const sub = theme.colors[2] ?? "#6366f1";
  const { visuals } = classifyElements(slide);
  const hasVisual = visuals.length > 0;

  const suggestions: DesignSuggestion[] = [
    {
      id: "hero-center",
      title: "강조 중앙 정렬",
      description: "제목과 핵심 요소를 슬라이드 중앙에 집중 배치합니다.",
      previewBg: { type: "linearGradient", angle: 135, stops: [{ color: "#ffffff", offset: 0 }, { color: "#eef2ff", offset: 1 }] },
      previewBoxes: hasVisual
        ? [{ x: 0.15, y: 0.1, w: 0.7, h: 0.2, kind: "text" }, { x: 0.2, y: 0.36, w: 0.6, h: 0.52, kind: "visual" }]
        : [{ x: 0.15, y: 0.28, w: 0.7, h: 0.2, kind: "text" }, { x: 0.22, y: 0.54, w: 0.56, h: 0.2, kind: "accent" }],
      buildCommands: (sl, sz) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const cmds: Command[] = [
          { type: "setSlideBackground", slideId: sl.id, background: { type: "linearGradient", angle: 135, stops: [{ color: "#ffffff", offset: 0 }, { color: "#eef2ff", offset: 1 }] } },
        ];
        const frames: [Id, Frame][] = [];
        if (vs.length) {
          frames.push(...stackFrames(ts, sz.width * 0.12, sz.height * 0.08, sz.width * 0.76, sz.height * 0.26, 16));
          frames.push(...gridFrames(vs, sz.width * 0.15, sz.height * 0.38, sz.width * 0.7, sz.height * 0.52, Math.min(2, vs.length)));
        } else {
          frames.push(...stackFrames(ts, sz.width * 0.14, sz.height * 0.24, sz.width * 0.72, sz.height * 0.52, 28));
        }
        if (frames.length) cmds.push({ type: "setFrames", frames });
        for (const t of ts) {
          const c = cloneWithColor(t, "#111827");
          if (c) cmds.push(c);
        }
        return cmds;
      },
    },
    {
      id: "split-left-text",
      title: "좌측 본문 · 우측 비주얼",
      description: "왼쪽에 설명을 모으고 오른쪽을 시각 자료로 채웁니다.",
      previewBg: { type: "solid", color: "#ffffff" },
      previewBoxes: [{ x: 0.08, y: 0.15, w: 0.4, h: 0.7, kind: "text" }, { x: 0.52, y: 0.12, w: 0.4, h: 0.76, kind: "visual" }],
      buildCommands: (sl, sz) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const frames: [Id, Frame][] = [];
        if (vs.length) {
          frames.push(...stackFrames(ts, sz.width * 0.06, sz.height * 0.14, sz.width * 0.42, sz.height * 0.72));
          frames.push(...gridFrames(vs, sz.width * 0.52, sz.height * 0.12, sz.width * 0.42, sz.height * 0.76, 1));
        } else {
          const half = Math.ceil(ts.length / 2);
          frames.push(...stackFrames(ts.slice(0, half), sz.width * 0.06, sz.height * 0.14, sz.width * 0.42, sz.height * 0.72));
          frames.push(...stackFrames(ts.slice(half), sz.width * 0.52, sz.height * 0.14, sz.width * 0.42, sz.height * 0.72));
        }
        const cmds: Command[] = [{ type: "setSlideBackground", slideId: sl.id, background: { type: "solid", color: "#ffffff" } }];
        if (frames.length) cmds.push({ type: "setFrames", frames });
        for (const t of ts) {
          const c = cloneWithColor(t, ink);
          if (c) cmds.push(c);
        }
        return cmds;
      },
    },
    {
      id: "split-right-text",
      title: "좌측 비주얼 · 우측 본문",
      description: "시선을 끄는 그림·차트를 왼쪽에, 내용을 오른쪽에 배치합니다.",
      previewBg: { type: "solid", color: "#f8fafc" },
      previewBoxes: [{ x: 0.08, y: 0.12, w: 0.4, h: 0.76, kind: "visual" }, { x: 0.52, y: 0.15, w: 0.4, h: 0.7, kind: "text" }],
      buildCommands: (sl, sz) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const frames: [Id, Frame][] = [];
        if (vs.length) {
          frames.push(...gridFrames(vs, sz.width * 0.06, sz.height * 0.12, sz.width * 0.42, sz.height * 0.76, 1));
          frames.push(...stackFrames(ts, sz.width * 0.52, sz.height * 0.14, sz.width * 0.42, sz.height * 0.72));
        } else {
          frames.push(...stackFrames(ts, sz.width * 0.5, sz.height * 0.14, sz.width * 0.44, sz.height * 0.72));
        }
        const cmds: Command[] = [{ type: "setSlideBackground", slideId: sl.id, background: { type: "solid", color: "#f8fafc" } }];
        if (frames.length) cmds.push({ type: "setFrames", frames });
        for (const t of ts) {
          const c = cloneWithColor(t, "#0f172a");
          if (c) cmds.push(c);
        }
        return cmds;
      },
    },
    {
      id: "top-header-grid",
      title: "상단 제목 + 다단 격자",
      description: "첫 번째 텍스트를 상단 헤더로 두고 나머지를 가지런히 나열합니다.",
      previewBg: { type: "solid", color: "#ffffff" },
      previewBoxes: [{ x: 0.08, y: 0.08, w: 0.84, h: 0.16, kind: "accent" }, { x: 0.08, y: 0.3, w: 0.4, h: 0.58, kind: "text" }, { x: 0.52, y: 0.3, w: 0.4, h: 0.58, kind: "visual" }],
      buildCommands: (sl, sz) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const header = ts[0];
        const rest = [...ts.slice(1), ...vs];
        const frames: [Id, Frame][] = [];
        if (header) {
          frames.push([header.id, { x: Math.round(sz.width * 0.06), y: Math.round(sz.height * 0.07), w: Math.round(sz.width * 0.88), h: Math.round(sz.height * 0.16), rotation: 0 }]);
        }
        if (rest.length) {
          const cols = rest.length >= 4 ? 3 : Math.min(2, rest.length);
          frames.push(...gridFrames(rest, sz.width * 0.06, sz.height * 0.28, sz.width * 0.88, sz.height * 0.64, cols));
        }
        const cmds: Command[] = [{ type: "setSlideBackground", slideId: sl.id, background: { type: "solid", color: "#ffffff" } }];
        if (frames.length) cmds.push({ type: "setFrames", frames });
        return cmds;
      },
    },
    {
      id: "dark-highlight",
      title: "어두운 강조 카드",
      description: "깊은 배경과 밝은 글자색으로 핵심 메시지를 돋보이게 합니다.",
      previewBg: { type: "linearGradient", angle: 145, stops: [{ color: "#0f172a", offset: 0 }, { color: "#1e1b4b", offset: 1 }] },
      previewBoxes: [{ x: 0.1, y: 0.16, w: 0.8, h: 0.22, kind: "accent" }, { x: 0.1, y: 0.44, w: 0.8, h: 0.4, kind: "text" }],
      buildCommands: (sl, sz) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const frames: [Id, Frame][] = [
          ...stackFrames(ts, sz.width * 0.08, sz.height * 0.14, sz.width * (vs.length ? 0.48 : 0.84), sz.height * 0.72),
          ...(vs.length ? gridFrames(vs, sz.width * 0.6, sz.height * 0.14, sz.width * 0.34, sz.height * 0.72, 1) : []),
        ];
        const cmds: Command[] = [
          { type: "setSlideBackground", slideId: sl.id, background: { type: "linearGradient", angle: 145, stops: [{ color: "#0f172a", offset: 0 }, { color: "#1e1b4b", offset: 1 }] } },
        ];
        if (frames.length) cmds.push({ type: "setFrames", frames });
        for (const t of ts) {
          const c = cloneWithColor(t, "#f8fafc");
          if (c) cmds.push(c);
        }
        return cmds;
      },
    },
    {
      id: "soft-accent-band",
      title: "테마 그라데이션 배너",
      description: "현재 테마 강조색을 바탕으로 조화로운 배경과 여백을 적용합니다.",
      previewBg: { type: "linearGradient", angle: 120, stops: [{ color: accent, offset: 0 }, { color: sub, offset: 1 }] },
      previewBoxes: [{ x: 0.1, y: 0.15, w: 0.8, h: 0.7, kind: "text" }],
      buildCommands: (sl, sz, th) => {
        const { texts: ts, visuals: vs } = classifyElements(sl);
        const c1 = th.colors[1] ?? "#2563eb";
        const c2 = th.colors[2] ?? "#6366f1";
        const all = [...ts, ...vs];
        const cmds: Command[] = [
          {
            type: "setSlideBackground",
            slideId: sl.id,
            background: { type: "linearGradient", angle: 120, stops: [{ color: `${c1}22`, offset: 0 }, { color: `${c2}22`, offset: 1 }] },
          },
        ];
        const frames = gridFrames(all, Math.round(W * 0.08), Math.round(H * 0.14), Math.round(sz.width * 0.84), Math.round(sz.height * 0.72), Math.min(2, Math.max(1, vs.length ? 2 : 1)));
        if (frames.length) cmds.push({ type: "setFrames", frames });
        for (const t of ts) {
          const c = cloneWithColor(t, "#111827");
          if (c) cmds.push(c);
        }
        return cmds;
      },
    },
  ];

  return suggestions;
}

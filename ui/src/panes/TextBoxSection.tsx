import { updateSelectedText } from "../editor/actions.ts";
import type { Element, TextContent } from "../model.ts";
import { RibbonNumber } from "../ribbon/components.tsx";

type Autofit = NonNullable<TextContent["autofit"]>;
type Side = "left" | "top" | "right" | "bottom";

const AUTOFITS: [Autofit, string, string][] = [
  ["none", "자동 맞춤 안 함", "글이 넘쳐도 상자와 글자 크기를 그대로 둡니다."],
  ["shrink", "넘치면 텍스트 크기 조정", "글이 상자보다 길면 글자를 줄여 상자 안에 맞춥니다."],
  ["resize", "도형을 텍스트 크기에 맞춤", "글 길이에 따라 상자 높이가 늘고 줄어듭니다."],
];

const SIDES: [Side, string][] = [
  ["left", "왼쪽"],
  ["right", "오른쪽"],
  ["top", "위쪽"],
  ["bottom", "아래쪽"],
];

/** 서식 창 "텍스트 상자" 칸: 자동 맞춤, 안쪽 여백 */
export function TextBoxSection({ els }: { els: Element[] }) {
  const texts = els.filter((e) => e.content.type === "text");
  if (!texts.length) return null;
  const t = texts[0].content as TextContent;
  const fit = t.autofit ?? "none";
  const inset = t.inset ?? { left: 0, top: 0, right: 0, bottom: 0 };

  const setFit = (v: Autofit) =>
    updateSelectedText((c) => {
      if (v === "none") delete c.autofit;
      else c.autofit = v;
    });
  const setInset = (side: Side, v: number) =>
    updateSelectedText((c) => {
      const next = { ...(c.inset ?? { left: 0, top: 0, right: 0, bottom: 0 }), [side]: Math.max(0, v) };
      if (Object.values(next).every((x) => x === 0)) delete c.inset;
      else c.inset = next;
    });

  return (
    <fieldset className="bg-kinds">
      <legend>텍스트 상자</legend>
      {AUTOFITS.map(([v, label, hint]) => (
        <label key={v} className="tb-radio" title={hint}>
          <input type="radio" name="tb-autofit" checked={fit === v} onChange={() => void setFit(v)} />
          {label}
        </label>
      ))}
      <div className="fmt-grid">
        {SIDES.map(([side, label]) => (
          <RibbonNumber
            key={side}
            label={`${label} 여백`}
            value={inset[side]}
            min={0}
            max={400}
            step={4}
            suffix="px"
            onCommit={(v) => void setInset(side, v)}
          />
        ))}
      </div>
    </fieldset>
  );
}

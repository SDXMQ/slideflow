import { useMemo } from "react";
import { Sparkles } from "lucide-react";
import { backgroundCss } from "../design/themes.ts";
import { buildDesignSuggestions } from "../design/suggestions.ts";
import { batch } from "../editor/actions.ts";
import { editor, useCurrentSlide, useEditor } from "../editor/store.ts";
import type { PaneDef } from "./registry.ts";

function DesignerPane() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const suggestions = useMemo(
    () => (doc && slide ? buildDesignSuggestions(slide, doc.meta.size, doc.theme) : []),
    [doc, slide],
  );

  if (!doc || !slide) return <div className="placeholder">슬라이드가 없습니다</div>;

  return (
    <div className="bg-pane designer-pane">
      <p className="bg-muted">현재 슬라이드의 텍스트와 시각 개체를 분석해 어울리는 배치와 배경을 제안합니다.</p>
      <div className="designer-list">
        {suggestions.map((sg) => (
          <button
            key={sg.id}
            type="button"
            className="designer-card"
            onClick={() => {
              const cmds = sg.buildCommands(slide, doc.meta.size, doc.theme);
              if (cmds.length) void editor().apply(cmds.length === 1 ? cmds[0] : batch(cmds));
            }}
          >
            <span className="designer-thumb" style={{ background: backgroundCss(sg.previewBg) }}>
              {sg.previewBoxes.map((b, i) => (
                <span
                  key={i}
                  className={`designer-box is-${b.kind}`}
                  style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
                />
              ))}
            </span>
            <span className="designer-info">
              <b>
                <Sparkles size={12} /> {sg.title}
              </b>
              <small>{sg.description}</small>
            </span>
          </button>
        ))}
      </div>
    </div>
  );
}

const pane: PaneDef = { id: "designer", title: "디자인 제안", width: 300, Component: DesignerPane };
export default pane;

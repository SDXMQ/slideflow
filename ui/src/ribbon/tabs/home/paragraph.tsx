import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { X } from "lucide-react";
import { updateSelectedText } from "../../../editor/actions.ts";
import { activeRichText } from "../../../canvas/richText.ts";
import { MAX_LIST_LEVEL, type NumberFormat, type Paragraph, type TextAlign } from "../../../model.ts";
import { MenuHeader, MenuItem, MenuSeparator } from "../../components.tsx";

/** 들여쓰기 한 단계 (px, 1920 폭 스테이지 기준) */
export const INDENT_STEP = 48;

export const BULLETS: [string | null, string][] = [
  [null, "기본 (수준마다 ● ○ ■)"],
  ["●", "채운 원"],
  ["○", "빈 원"],
  ["■", "채운 사각형"],
  ["□", "빈 사각형"],
  ["◆", "마름모"],
  ["➤", "화살표"],
  ["✓", "체크"],
  ["★", "별"],
  ["–", "줄표"],
];

export const NUMBERS: [NumberFormat, string][] = [
  ["decimal", "1. 2. 3."],
  ["lowerAlpha", "a. b. c."],
  ["upperAlpha", "A. B. C."],
  ["lowerRoman", "i. ii. iii."],
  ["upperRoman", "I. II. III."],
  ["hangul", "가. 나. 다."],
  ["hangulConsonant", "ㄱ. ㄴ. ㄷ."],
];

const isNumberFormat = (m: string | undefined) => NUMBERS.some(([f]) => f === m);

/** 글머리 기호/번호 매기기 켜기·끄기 (marker 를 주면 그 모양으로 켠다) */
export function setListStyle(kind: "bullet" | "ordered", marker: string | null | undefined, on: boolean) {
  return updateSelectedText((t) =>
    t.paragraphs.forEach((p) => {
      if (!on) {
        delete p.list;
        delete p.level;
        delete p.marker;
        delete p.start;
        return;
      }
      if (p.list !== kind) delete p.start;
      p.list = kind;
      if (marker) p.marker = marker;
      else if (marker === null || (kind === "bullet") === isNumberFormat(p.marker)) delete p.marker;
    }),
  );
}

/** 목록 수준(목록 문단) 또는 텍스트 앞 들여쓰기(일반 문단)를 한 단계 늘리거나 줄인다 */
export function stepIndent(dir: 1 | -1) {
  const rt = activeRichText();
  if (rt?.editor.isActive("listItem")) {
    const chain = rt.editor.chain().focus();
    (dir > 0 ? chain.sinkListItem("listItem") : chain.liftListItem("listItem")).run();
    return;
  }
  return updateSelectedText((t) =>
    t.paragraphs.forEach((p) => {
      if (p.list) {
        const level = Math.max(0, Math.min(MAX_LIST_LEVEL, (p.level ?? 0) + dir));
        if (level) p.level = level;
        else delete p.level;
      } else {
        const indent = Math.max(0, (p.indent ?? 0) + dir * INDENT_STEP);
        if (indent) p.indent = indent;
        else delete p.indent;
      }
    }),
  );
}

export function BulletMenu({ para, close }: { para?: Paragraph; close: () => void }) {
  const cur = para?.list === "bullet" ? (para.marker ?? null) : undefined;
  return (
    <>
      <MenuHeader>글머리 기호</MenuHeader>
      {BULLETS.map(([m, label]) => (
        <MenuItem
          key={label}
          label={m ? `${m}  ${label}` : label}
          checked={cur === m}
          onClick={() => {
            close();
            void setListStyle("bullet", m, true);
          }}
        />
      ))}
      <MenuSeparator />
      <MenuItem
        label="없음"
        checked={para?.list !== "bullet"}
        onClick={() => {
          close();
          void setListStyle("bullet", null, false);
        }}
      />
    </>
  );
}

export function NumberMenu({ para, close }: { para?: Paragraph; close: () => void }) {
  const ordered = para?.list === "ordered";
  const cur = ordered ? (para?.marker ?? "decimal") : undefined;
  const [start, setStart] = useState(String(para?.start ?? 1));
  return (
    <>
      <MenuHeader>번호 형식</MenuHeader>
      {NUMBERS.map(([f, label]) => (
        <MenuItem
          key={f}
          label={label}
          checked={cur === f}
          onClick={() => {
            close();
            void setListStyle("ordered", f === "decimal" ? null : f, true);
          }}
        />
      ))}
      <MenuSeparator />
      <label className="pg-start">
        시작 번호
        <input
          type="number"
          min={1}
          max={9999}
          value={start}
          onChange={(e) => setStart(e.target.value)}
          onKeyDown={(e) => {
            if (e.key !== "Enter") return;
            const n = Math.round(Number(start));
            if (!(n >= 1)) return;
            close();
            void updateSelectedText((t) => {
              // 목록의 첫 문단에만 시작 번호를 둔다
              const first = t.paragraphs.find((p) => p.list === "ordered");
              t.paragraphs.forEach((p) => p.list === "ordered" && delete p.start);
              if (first && n !== 1) first.start = n;
            });
          }}
        />
      </label>
      <MenuSeparator />
      <MenuItem
        label="없음"
        checked={!ordered}
        onClick={() => {
          close();
          void setListStyle("ordered", null, false);
        }}
      />
    </>
  );
}

type FirstKind = "none" | "first" | "hanging";

const ALIGN_LABELS: [TextAlign, string][] = [
  ["left", "왼쪽"],
  ["center", "가운데"],
  ["right", "오른쪽"],
  ["justify", "양쪽"],
];

/** 빈칸이면 undefined (기본값) */
const parseNum = (v: string) => {
  if (v.trim() === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
};

/** 단락 대화 상자: 맞춤, 들여쓰기(텍스트 앞·첫 줄/내어쓰기), 간격(앞·뒤·줄 간격). 선택한 텍스트의 모든 문단에 적용 */
export function ParagraphDialog({ para, onClose }: { para?: Paragraph; onClose: () => void }) {
  const fl = para?.firstLine ?? 0;
  const [align, setAlign] = useState<TextAlign>(para?.align ?? "left");
  const [indent, setIndent] = useState(String(para?.indent ?? 0));
  const [firstKind, setFirstKind] = useState<FirstKind>(fl > 0 ? "first" : fl < 0 ? "hanging" : "none");
  const [firstBy, setFirstBy] = useState(String(Math.abs(fl) || INDENT_STEP));
  const [before, setBefore] = useState(para?.spaceBefore === undefined ? "" : String(para.spaceBefore));
  const [after, setAfter] = useState(para?.spaceAfter === undefined ? "" : String(para.spaceAfter));
  const [lineHeight, setLineHeight] = useState(para?.lineHeight === undefined ? "" : String(para.lineHeight));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const apply = async () => {
    const ind = parseNum(indent);
    const by = Math.abs(parseNum(firstBy) ?? 0);
    const first = firstKind === "none" || !by ? undefined : firstKind === "first" ? by : -by;
    const b = parseNum(before);
    const a = parseNum(after);
    const lh = parseNum(lineHeight);
    const put = <K extends "indent" | "firstLine" | "spaceBefore" | "spaceAfter" | "lineHeight">(p: Paragraph, k: K, v: number | undefined) => {
      if (v === undefined || (k === "indent" && v === 0) || (k === "lineHeight" && v <= 0)) delete p[k];
      else p[k] = v;
    };
    await updateSelectedText((t) =>
      t.paragraphs.forEach((p) => {
        p.align = align;
        put(p, "indent", ind === undefined ? undefined : Math.max(0, ind));
        put(p, "firstLine", first);
        put(p, "spaceBefore", b === undefined ? undefined : Math.max(0, b));
        put(p, "spaceAfter", a === undefined ? undefined : Math.max(0, a));
        put(p, "lineHeight", lh === undefined ? undefined : Math.min(5, Math.max(0.5, lh)));
      }),
    );
    onClose();
  };

  return createPortal(
    <div className="ins-modal-backdrop" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="ins-modal pg-dialog" role="dialog" aria-label="단락">
        <div className="ins-modal-title">
          <span>단락</span>
          <button type="button" className="icon-btn" title="닫기" onClick={onClose}>
            <X size={16} />
          </button>
        </div>
        <div className="ins-modal-body">
          <div className="ins-field-head">일반</div>
          <label className="pg-row">
            <span>맞춤</span>
            <select value={align} onChange={(e) => setAlign(e.target.value as TextAlign)}>
              {ALIGN_LABELS.map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </label>

          <div className="ins-field-head">들여쓰기</div>
          <label className="pg-row">
            <span>텍스트 앞</span>
            <input type="number" min={0} step={8} value={indent} onChange={(e) => setIndent(e.target.value)} />
            <em>px</em>
          </label>
          <div className="pg-row">
            <span>첫 줄</span>
            <select value={firstKind} onChange={(e) => setFirstKind(e.target.value as FirstKind)}>
              <option value="none">없음</option>
              <option value="first">첫 줄 들여쓰기</option>
              <option value="hanging">내어쓰기</option>
            </select>
            <input type="number" min={0} step={8} value={firstBy} disabled={firstKind === "none"} onChange={(e) => setFirstBy(e.target.value)} />
            <em>px</em>
          </div>

          <div className="ins-field-head">간격</div>
          <label className="pg-row">
            <span>단락 앞</span>
            <input type="number" min={0} step={4} placeholder="기본" value={before} onChange={(e) => setBefore(e.target.value)} />
            <em>px</em>
          </label>
          <label className="pg-row">
            <span>단락 뒤</span>
            <input type="number" min={0} step={4} placeholder="기본" value={after} onChange={(e) => setAfter(e.target.value)} />
            <em>px</em>
          </label>
          <label className="pg-row">
            <span>줄 간격</span>
            <input type="number" min={0.5} max={5} step={0.05} placeholder="기본" value={lineHeight} onChange={(e) => setLineHeight(e.target.value)} />
            <em>배</em>
          </label>
          <p className="ins-muted pg-note">빈칸은 기본값입니다. 선택한 텍스트 상자의 모든 단락에 적용됩니다.</p>
        </div>
        <div className="ins-modal-actions">
          <button type="button" className="ins-btn is-primary" onClick={() => void apply()}>
            확인
          </button>
          <button type="button" className="ins-btn" onClick={onClose}>
            취소
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

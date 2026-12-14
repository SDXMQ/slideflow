import {
  AArrowDown,
  AArrowUp,
  AlignCenter,
  AlignJustify,
  AlignLeft,
  AlignRight,
  AlignVerticalJustifyCenter,
  AlignVerticalJustifyEnd,
  AlignVerticalJustifyStart,
  Baseline,
  Bold,
  CaseSensitive,
  Circle,
  ClipboardPaste,
  Columns3,
  Copy,
  Italic,
  LayoutTemplate,
  ListRestart,
  Layers,
  List,
  ListOrdered,
  MoveVertical,
  Network,
  PaintBucket,
  Paintbrush,
  PenLine,
  Plus,
  RemoveFormatting,
  Replace,
  Scissors,
  Search,
  Sparkles,
  Square,
  SquareDashedMousePointer,
  Type,
  Underline,
  UnfoldVertical,
  FolderOpen,
  Highlighter,
  IndentDecrease,
  IndentIncrease,
  Mic,
  MicOff,
  Pilcrow,
  Strikethrough,
  Subscript,
  Superscript,
} from "lucide-react";
import { useEffect, useReducer, useState } from "react";
import {
  addSlide,
  applyToSelection,
  copySelection,
  cutSelection,
  insertElement,
  newElement,
  paste,
  selectAll,
  textContent,
  toggleRunMark,
  updateSelectedRuns,
  updateSelectedText,
} from "../../editor/actions.ts";
import { registerFont } from "../../design/fonts.ts";
import { applyLayout, layoutChoices, slideFor, type LayoutPreset } from "../../editor/layouts.ts";
import { DICTATION_LANGS, useDictation } from "../../editor/dictation.ts";
import { shapeTool } from "../../editor/insert.ts";
import { convertTextToDiagram, DIAGRAM_LAYOUTS } from "../../editor/objects.ts";
import { editor, useEditor, useSelectedElements } from "../../editor/store.ts";
import { clone, type Command, type Element, type Run, type Style, type TextAlign, type TextDirection } from "../../model.ts";
import {
  ColorDropdown,
  ColorPalette,
  MenuHeader,
  MenuItem,
  MenuSeparator,
  RibbonButton,
  RibbonDropdown,
  RibbonGroup,
  RibbonRow,
  RibbonSelect,
  RibbonStack,
} from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";
import { ArrangeMenu } from "./home/arrange.tsx";
import { FindReplace } from "./home/findReplace.tsx";
import { FontPicker } from "./home/fontPicker.tsx";
import { SectionMenu } from "./home/sections.tsx";
import { BulletMenu, NumberMenu, ParagraphDialog, setListStyle, stepIndent } from "./home/paragraph.tsx";
import { FrontendOnly } from "../../editor/mode.ts";

const SIZES = [12, 14, 16, 18, 20, 24, 28, 32, 36, 40, 48, 54, 60, 72, 88, 96, 120, 144];
const DEFAULT_SIZE = 32;
const WEIGHTS: [number, string][] = [
  [100, "아주 가늘게"],
  [300, "가늘게"],
  [400, "보통"],
  [500, "중간"],
  [600, "약간 굵게"],
  [700, "굵게"],
  [800, "아주 굵게"],
  [900, "가장 굵게"],
];
const SPACINGS: [number, string][] = [
  [-0.05, "매우 좁게"],
  [-0.025, "좁게"],
  [0, "표준"],
  [0.05, "넓게"],
  [0.1, "매우 넓게"],
];
/** 0 = 기본 */
const LINE_HEIGHTS = [0, 1, 1.15, 1.5, 2, 2.5, 3];
const DEFAULT_COLOR = "#111827";
/** 선택자에서 매번 새 배열을 돌려주면 zustand 가 무한 렌더링하므로 상수 사용 */
const NO_COLORS: string[] = [];

function textElements(els: Element[]) {
  return els.filter((e) => e.content.type === "text");
}

/** 선택된 텍스트의 첫 런 (서식 표시용) */
function firstRun(els: Element[]): Run | undefined {
  const t = textElements(els)[0];
  return t && t.content.type === "text" ? t.content.paragraphs[0]?.runs[0] : undefined;
}

function firstPara(els: Element[]) {
  const t = textElements(els)[0];
  return t && t.content.type === "text" ? t.content.paragraphs[0] : undefined;
}

function LayoutThumb({ layout }: { layout: LayoutPreset }) {
  return (
    <span className="layout-thumb">
      {layout.boxes.map((b, i) => (
        <span
          key={i}
          className={`layout-box layout-${b.kind}`}
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
        />
      ))}
    </span>
  );
}

function LayoutMenu({ onPick }: { onPick: (id: string) => void }) {
  const doc = useEditor((s) => s.doc);
  return (
    <div className="layout-grid">
      {layoutChoices(doc).map((l) => (
        <button key={l.id} type="button" className="layout-item" onClick={() => onPick(l.id)}>
          <LayoutThumb layout={l} />
          <span>{l.name}</span>
        </button>
      ))}
    </div>
  );
}

// ---------- 서식 복사 ----------
/**
 * 서식 복사: 한 번 누르면 다음에 고른 개체 하나에, 두 번 누르면(빠르게)
 * 끌 때까지 고르는 개체마다 적용한다. Esc 나 버튼을 다시 누르면 끝.
 * 복사하는 것: 채우기·선·그림자·투명도·흐림(style), 효과, 텍스트면 첫 글자의 글꼴 서식.
 */
let painter: { style: Style; effects: Element["effects"]; run?: Run; sticky: boolean } | null = null;
let painterUnsub: (() => void) | null = null;
let painterStartedAt = 0;

function startFormatPainter(src: Element, onDone: () => void, sticky = false) {
  const run = src.content.type === "text" ? src.content.paragraphs[0]?.runs[0] : undefined;
  painter = { style: clone(src.style), effects: clone(src.effects), run: run && { ...run, text: "" }, sticky };
  painterStartedAt = Date.now();
  painterUnsub?.();
  document.body.classList.add("format-painter");
  const onKey = (e: KeyboardEvent) => {
    if (e.key !== "Escape") return;
    stopFormatPainter();
    onDone();
  };
  window.addEventListener("keydown", onKey);
  const unsubStore = useEditor.subscribe((st, prev) => {
    if (st.selection === prev.selection || st.selection.length === 0) return;
    if (st.selection.length === 1 && st.selection[0] === src.id) return;
    const p = painter;
    if (!p) return;
    if (!p.sticky) {
      stopFormatPainter();
      onDone();
    }
    applyToSelection((el) => {
      const base: Command[] = [
        { type: "setStyle", elementId: el.id, style: clone(p.style) },
        { type: "setEffects", elementId: el.id, effects: clone(p.effects) },
      ];
      if (el.content.type === "text" && p.run) {
        const { type: _t, ...rest } = el.content;
        const content = clone(rest);
        const { text: _x, link: _l, ...fmt } = p.run;
        content.paragraphs.forEach((para) => para.runs.forEach((r) => Object.assign(r, fmt)));
        base.push({ type: "setTextContent", elementId: el.id, content });
      }
      return { type: "batch", commands: base };
    });
  });
  painterUnsub = () => {
    unsubStore();
    window.removeEventListener("keydown", onKey);
  };
}

function stopFormatPainter() {
  painter = null;
  painterUnsub?.();
  painterUnsub = null;
  document.body.classList.remove("format-painter");
}

/** 서식 복사 버튼: 켜기 / (빠르게 두 번) 계속 켜 두기 / 끄기 */
export function toggleFormatPainter(src: Element | undefined, onDone: () => void) {
  if (painter && !painter.sticky && Date.now() - painterStartedAt < 400 && src) {
    startFormatPainter(src, onDone, true);
  } else if (painter) {
    stopFormatPainter();
  } else if (src) {
    startFormatPainter(src, onDone);
  }
  onDone();
}

// ---------- 스타일 편집 ----------
const setStyle = (fn: (s: Style) => void) =>
  applyToSelection((el) => {
    const style = clone(el.style);
    fn(style);
    return { type: "setStyle", elementId: el.id, style };
  });

const QUICK_STYLES: { name: string; style: Partial<Style>; color: string }[] = [
  { name: "채우기 강조", style: { fill: { type: "solid", color: "#4f46e5" } }, color: "#ffffff" },
  { name: "채우기 밝게", style: { fill: { type: "solid", color: "#e0e7ff" }, border: { width: 2, color: "#4f46e5", style: "solid" } }, color: "#1e1b4b" },
  { name: "윤곽선만", style: { fill: { type: "none" }, border: { width: 3, color: "#111827", style: "solid" } }, color: "#111827" },
  { name: "둥근 카드", style: { fill: { type: "solid", color: "#ffffff" }, radius: 24, shadow: { x: 0, y: 8, blur: 24, spread: 0, color: "#0000002e" } }, color: "#111827" },
  { name: "그라디언트", style: { fill: { type: "linearGradient", angle: 135, stops: [{ color: "#6366f1", offset: 0 }, { color: "#ec4899", offset: 1 }] } }, color: "#ffffff" },
  { name: "어둡게", style: { fill: { type: "solid", color: "#111827" } }, color: "#f9fafb" },
];

function HomeTab() {
  const sel = useSelectedElements();
  const tool = useEditor((s) => s.tool);
  const rightPane = useEditor((s) => s.rightPane);
  const listening = useDictation((s) => s.listening);
  const dictLang = useDictation((s) => s.lang);
  const interim = useDictation((s) => s.interim);
  const clipboard = useEditor((s) => s.clipboard);
  const theme = useEditor((s) => s.doc?.theme.colors ?? NO_COLORS);
  const bodyFont = useEditor((s) => s.doc?.theme.fonts.body.family);
  useEditor((s) => s.doc?.fonts); // 글꼴 목록이 바뀌면 다시 그린다
  const has = sel.length > 0;
  const texts = textElements(sel);
  const hasText = texts.length > 0;
  const run = firstRun(sel);
  const para = firstPara(sel);
  const firstText = texts[0]?.content.type === "text" ? texts[0].content : undefined;
  const vAlign = firstText?.verticalAlign;
  const tDir: TextDirection = firstText?.direction ?? "horizontal";
  const tCols = firstText?.columns ?? 1;
  const singleText = sel.length === 1 && texts.length === 1 ? texts[0] : undefined;
  const allRuns = (pred: (r: Run) => boolean) =>
    hasText && texts.every((t) => t.content.type === "text" && t.content.paragraphs.every((p) => p.runs.every(pred)));

  const [, rerender] = useReducer((x: number) => x + 1, 0);
  useEffect(() => () => stopFormatPainter(), []);

  const toggleMark = toggleRunMark;
  const setSize = (v: number) => Number.isFinite(v) && v > 0 && updateSelectedRuns((r) => (r.size = Math.min(800, v)));
  const stepSize = (dir: 1 | -1) =>
    updateSelectedRuns((r) => {
      const cur = r.size ?? DEFAULT_SIZE;
      const next = dir > 0 ? SIZES.find((s) => s > cur) ?? cur + 12 : [...SIZES].reverse().find((s) => s < cur) ?? Math.max(1, cur - 2);
      r.size = next;
    });
  const setAlign = (align: TextAlign) => updateSelectedText((t) => t.paragraphs.forEach((p) => (p.align = align)));
  const setList = (kind: "bullet" | "ordered") => setListStyle(kind, undefined, para?.list !== kind);
  const setScript = (v: "super" | "sub") => {
    const on = !allRuns((r) => r.script === v);
    updateSelectedRuns((r) => {
      if (on) r.script = v;
      else delete r.script;
    });
  };
  const [paraDialog, setParaDialog] = useState(false);

  /** 고른 뒤 슬라이드에서 끌어서 그린다 (클릭하면 기본 크기, 다시 누르면 취소) */
  const insertShape = (shape: "rect" | "ellipse") => editor().setTool(tool === shapeTool(shape) ? "select" : shapeTool(shape));
  const insertTextBox = () => insertElement(newElement({ type: "text", ...textContent("텍스트를 입력하세요", { size: DEFAULT_SIZE }) }, { x: 560, y: 470, w: 800, h: 140 }));

  const fillColor = sel[0]?.style.fill.type === "solid" ? sel[0].style.fill.color : theme[1] ?? "#2563eb";
  const lineColor = sel[0]?.style.border?.color ?? "#111827";

  return (
    <>
      <RibbonGroup label="클립보드">
        <RibbonButton size="large" icon={ClipboardPaste} label="붙여넣기" disabled={clipboard.length === 0} onClick={() => paste()} title="붙여넣기 (Ctrl+V)" />
        <RibbonStack>
          <RibbonButton icon={Scissors} label="잘라내기" disabled={!has} onClick={cutSelection} title="잘라내기 (Ctrl+X)" />
          <RibbonButton icon={Copy} label="복사" disabled={!has} onClick={copySelection} title="복사 (Ctrl+C)" />
          <RibbonButton
            icon={Paintbrush}
            label={painter?.sticky ? "서식 복사 (계속)" : "서식 복사"}
            disabled={!painter && sel.length !== 1}
            active={painter !== null}
            onClick={() => toggleFormatPainter(sel[0], rerender)}
            title="서식 복사: 누른 뒤 다른 개체를 클릭하면 서식을 적용합니다. 빠르게 두 번 누르면 여러 개체에 계속 적용하고, Esc 로 끝냅니다"
          />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="슬라이드">
        <RibbonDropdown
          size="large"
          icon={Plus}
          label="새 슬라이드"
          split
          title="새 슬라이드 (Ctrl+M)"
          onClick={() => {
            const doc = editor().doc;
            if (doc) addSlide(slideFor(doc));
          }}
        >
          {(close) => (
            <>
              <MenuHeader>레이아웃</MenuHeader>
              <LayoutMenu
                onPick={(id) => {
                  close();
                  const doc = editor().doc;
                  if (doc) addSlide(slideFor(doc, id));
                }}
              />
            </>
          )}
        </RibbonDropdown>
        <RibbonStack>
          <RibbonDropdown icon={LayoutTemplate} label="레이아웃">
            {(close) => (
              <LayoutMenu
                onPick={(id) => {
                  close();
                  applyLayout(id);
                }}
              />
            )}
          </RibbonDropdown>
          <RibbonButton
            icon={ListRestart}
            label="다시 설정"
            title="개체 틀의 위치·크기·서식을 레이아웃대로 되돌립니다"
            onClick={() => {
              const s = editor();
              const slide = s.doc?.slides.find((x) => x.id === s.currentSlideId);
              if (slide?.layout) void applyLayout(slide.layout);
            }}
          />
          <SectionMenu />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="글꼴">
        <RibbonStack>
          <RibbonRow>
            <FontPicker
              width={150}
              disabled={!hasText}
              value={run?.font ?? bodyFont ?? "Pretendard"}
              onPick={(name) => void registerFont(name).then(() => updateSelectedRuns((r) => (r.font = name)))}
            />
            <RibbonSelect
              width={56}
              title="글꼴 크기"
              editable
              disabled={!hasText}
              value={String(run?.size ?? DEFAULT_SIZE)}
              options={SIZES.map((s) => ({ value: String(s) }))}
              onChange={(v) => setSize(Number(v))}
            />
            <RibbonButton size="icon" icon={AArrowUp} label="글꼴 크기 크게" disabled={!hasText} onClick={() => stepSize(1)} />
            <RibbonButton size="icon" icon={AArrowDown} label="글꼴 크기 작게" disabled={!hasText} onClick={() => stepSize(-1)} />
            <RibbonButton
              size="icon"
              icon={RemoveFormatting}
              label="모든 서식 지우기"
              disabled={!hasText}
              onClick={() =>
                updateSelectedRuns((r) =>
                  ["bold", "italic", "underline", "strike", "script", "highlight", "color", "size", "font", "weight", "letterSpacing"].forEach((k) => delete r[k as keyof Run]),
                )
              }
            />
            <FrontendOnly>
              <RibbonButton size="icon" icon={FolderOpen} label="글꼴 관리 (웹 글꼴·PC 글꼴·글꼴 파일 가져오기)" onClick={() => editor().toggleRightPane("fonts")} />
            </FrontendOnly>
          </RibbonRow>
          <RibbonRow>
            <RibbonButton size="icon" icon={Bold} label="굵게 (Ctrl+B)" active={allRuns((r) => !!r.bold)} disabled={!hasText} onClick={() => toggleMark("bold")} />
            <RibbonButton size="icon" icon={Italic} label="기울임꼴 (Ctrl+I)" active={allRuns((r) => !!r.italic)} disabled={!hasText} onClick={() => toggleMark("italic")} />
            <RibbonButton size="icon" icon={Underline} label="밑줄 (Ctrl+U)" active={allRuns((r) => !!r.underline)} disabled={!hasText} onClick={() => toggleMark("underline")} />
            <RibbonButton size="icon" icon={Strikethrough} label="취소선" active={allRuns((r) => !!r.strike)} disabled={!hasText} onClick={() => toggleMark("strike")} />
              <RibbonButton size="icon" icon={Superscript} label="위 첨자 (Ctrl+Shift+=)" active={allRuns((r) => r.script === "super")} disabled={!hasText} onClick={() => setScript("super")} />
              <RibbonButton size="icon" icon={Subscript} label="아래 첨자 (Ctrl+=)" active={allRuns((r) => r.script === "sub")} disabled={!hasText} onClick={() => setScript("sub")} />
              <RibbonDropdown size="icon" icon={CaseSensitive} label="굵기·자간" disabled={!hasText}>
                {(close) => (
                  <>
                    <MenuHeader>굵기</MenuHeader>
                    {WEIGHTS.map(([w, label]) => (
                      <MenuItem
                        key={w}
                        label={`${label} (${w})`}
                        checked={(run?.weight ?? (run?.bold ? 700 : 400)) === w}
                        onClick={() => {
                          close();
                          updateSelectedRuns((r) => {
                            delete r.bold;
                            if (w === 400) delete r.weight;
                            else r.weight = w;
                          });
                        }}
                      />
                    ))}
                    <MenuSeparator />
                    <MenuHeader>자간</MenuHeader>
                    {SPACINGS.map(([v, label]) => (
                      <MenuItem
                        key={v}
                        label={label}
                        checked={(run?.letterSpacing ?? 0) === v}
                        onClick={() => {
                          close();
                          updateSelectedRuns((r) => {
                            if (v === 0) delete r.letterSpacing;
                            else r.letterSpacing = v;
                          });
                        }}
                      />
                    ))}
                  </>
                )}
              </RibbonDropdown>
            <ColorDropdown
              icon={Baseline}
              label="글꼴 색"
              color={run?.color ?? DEFAULT_COLOR}
              themeColors={theme}
              allowNone
              noneLabel="자동"
              disabled={!hasText}
              onPick={(c) =>
                updateSelectedRuns((r) => {
                  if (c) r.color = c;
                  else delete r.color;
                })
              }
            />
            <ColorDropdown
              icon={Highlighter}
              label="텍스트 강조 색"
              color={run?.highlight ?? "#fde047"}
              themeColors={["#fde047", "#86efac", "#67e8f9", "#f9a8d4", "#c4b5fd", "#fdba74"]}
              allowNone
              noneLabel="색 없음"
              disabled={!hasText}
              onPick={(c) =>
                updateSelectedRuns((r) => {
                  if (c) r.highlight = c;
                  else delete r.highlight;
                })
              }
            />
          </RibbonRow>
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="단락">
        <RibbonStack>
          <RibbonRow>
            <RibbonDropdown size="icon" split icon={List} label="글머리 기호" active={para?.list === "bullet"} disabled={!hasText} onClick={() => setList("bullet")}>
              {(close) => <BulletMenu para={para} close={close} />}
            </RibbonDropdown>
            <RibbonDropdown size="icon" split icon={ListOrdered} label="번호 매기기" active={para?.list === "ordered"} disabled={!hasText} onClick={() => setList("ordered")}>
              {(close) => <NumberMenu para={para} close={close} />}
            </RibbonDropdown>
            <RibbonButton size="icon" icon={IndentDecrease} label="목록 수준 줄임 (Shift+Tab)" disabled={!hasText} onClick={() => stepIndent(-1)} />
            <RibbonButton size="icon" icon={IndentIncrease} label="목록 수준 늘림 (Tab)" disabled={!hasText} onClick={() => stepIndent(1)} />
              <RibbonDropdown size="icon" icon={AlignVerticalJustifyStart} label="텍스트 맞춤" disabled={!hasText}>
                {(close) => (
                  <>
                    {(
                      [
                        ["top", "위쪽", AlignVerticalJustifyStart],
                        ["middle", "중간", AlignVerticalJustifyCenter],
                        ["bottom", "아래쪽", AlignVerticalJustifyEnd],
                      ] as const
                    ).map(([v, label, icon]) => (
                      <MenuItem
                        key={v}
                        icon={icon}
                        label={label}
                        checked={vAlign === v}
                        onClick={() => {
                          close();
                          updateSelectedText((t) => (t.verticalAlign = v));
                        }}
                      />
                    ))}
                  </>
                )}
              </RibbonDropdown>
              <RibbonDropdown size="icon" icon={UnfoldVertical} label="줄 간격" disabled={!hasText}>
                {(close) => (
                  <>
                    {LINE_HEIGHTS.map((v) => (
                      <MenuItem
                        key={v}
                        label={v === 0 ? "기본" : Number.isInteger(v) ? v.toFixed(1) : String(v)}
                        checked={(para?.lineHeight ?? 0) === v}
                        onClick={() => {
                          close();
                          updateSelectedText((t) =>
                            t.paragraphs.forEach((p) => {
                              if (v === 0) delete p.lineHeight;
                              else p.lineHeight = v;
                            }),
                          );
                        }}
                      />
                    ))}
                  </>
                )}
              </RibbonDropdown>
          </RibbonRow>
          <RibbonRow>
            {(
              [
                ["left", "왼쪽 맞춤", AlignLeft],
                ["center", "가운데 맞춤", AlignCenter],
                ["right", "오른쪽 맞춤", AlignRight],
                ["justify", "양쪽 맞춤", AlignJustify],
              ] as const
            ).map(([v, label, icon]) => (
              <RibbonButton key={v} size="icon" icon={icon} label={label} active={hasText && para?.align === v} disabled={!hasText} onClick={() => setAlign(v)} />
            ))}
            <RibbonButton size="icon" icon={Pilcrow} label="단락 설정 (들여쓰기·간격)" disabled={!hasText} onClick={() => setParaDialog(true)} />
            <RibbonDropdown size="icon" icon={MoveVertical} label="텍스트 방향" disabled={!hasText}>
              {(close) => (
                <>
                  {(
                    [
                      ["horizontal", "가로"],
                      ["rotate90", "모든 텍스트 90° 회전"],
                      ["rotate270", "모든 텍스트 270° 회전"],
                      ["vertical", "세로쓰기 (한 글자씩)"],
                    ] as const
                  ).map(([v, label]) => (
                    <MenuItem
                      key={v}
                      label={label}
                      checked={tDir === v}
                      onClick={() => {
                        close();
                        void updateSelectedText((t) => {
                          if (v === "horizontal") delete t.direction;
                          else t.direction = v;
                        });
                      }}
                    />
                  ))}
                </>
              )}
            </RibbonDropdown>
            <RibbonDropdown size="icon" icon={Columns3} label="단 추가/제거" disabled={!hasText}>
              {(close) => (
                <>
                  {([1, 2, 3] as const).map((n) => (
                    <MenuItem
                      key={n}
                      label={`${n}단`}
                      checked={tCols === n}
                      onClick={() => {
                        close();
                        void updateSelectedText((t) => {
                          if (n === 1) {
                            delete t.columns;
                            delete t.columnGap;
                          } else {
                            t.columns = n;
                          }
                        });
                      }}
                    />
                  ))}
                </>
              )}
            </RibbonDropdown>
            <RibbonDropdown size="icon" icon={Network} label="다이어그램으로 변환" disabled={!singleText}>
              {(close) => (
                <>
                  {DIAGRAM_LAYOUTS.map((l) => (
                    <MenuItem
                      key={l.layout}
                      label={l.name}
                      onClick={() => {
                        close();
                        if (singleText) void convertTextToDiagram(singleText, l.layout);
                      }}
                    />
                  ))}
                </>
              )}
            </RibbonDropdown>
          </RibbonRow>
        </RibbonStack>
      </RibbonGroup>

      {paraDialog && <ParagraphDialog para={para} onClose={() => setParaDialog(false)} />}

      <RibbonGroup label="그리기">
        <div className="shape-quick">
          <button type="button" className="shape-quick-item" title="텍스트 상자" onClick={insertTextBox}>
            <Type size={18} />
          </button>
          <button type="button" className={`shape-quick-item${tool === shapeTool("rect") ? " is-on" : ""}`} title="사각형 (끌어서 그리기)" aria-pressed={tool === shapeTool("rect")} onClick={() => insertShape("rect")}>
            <Square size={18} />
          </button>
          <button type="button" className={`shape-quick-item${tool === shapeTool("ellipse") ? " is-on" : ""}`} title="타원 (끌어서 그리기)" aria-pressed={tool === shapeTool("ellipse")} onClick={() => insertShape("ellipse")}>
            <Circle size={18} />
          </button>
        </div>
        <RibbonDropdown size="large" icon={Layers} label="정렬" disabled={!has}>
          {(close) => <ArrangeMenu close={close} />}
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Sparkles} label="빠른 스타일" disabled={!has}>
          {(close) => (
            <div className="quick-styles">
              {QUICK_STYLES.map((q) => (
                <button
                  key={q.name}
                  type="button"
                  className="quick-style"
                  title={q.name}
                  style={previewCss(q.style)}
                  onClick={() => {
                    close();
                    applyToSelection((el) => {
                      const style = { ...clone(el.style), border: undefined, shadow: undefined, radius: 0, ...clone(q.style) };
                      const cmds = [{ type: "setStyle", elementId: el.id, style }];
                      if (el.content.type === "text") {
                        const { type: _t, ...rest } = el.content;
                        const content = clone(rest);
                        content.paragraphs.forEach((p) => p.runs.forEach((r) => (r.color = q.color)));
                        cmds.push({ type: "setTextContent", elementId: el.id, content } as never);
                      }
                      return { type: "batch", commands: cmds };
                    });
                  }}
                >
                  <span style={{ color: q.color }}>가</span>
                </button>
              ))}
            </div>
          )}
        </RibbonDropdown>
        <RibbonStack>
          <ColorDropdown
            size="small"
            icon={PaintBucket}
            label="도형 채우기"
            color={fillColor}
            themeColors={theme}
            allowNone
            noneLabel="채우기 없음"
            disabled={!has}
            onPick={(c) => setStyle((s) => (s.fill = c ? { type: "solid", color: c } : { type: "none" }))}
          />
          <RibbonDropdown size="small" icon={PenLine} label="도형 윤곽선" colorBar={lineColor} disabled={!has}>
            {(close) => (
              <>
                <ColorPalette
                  themeColors={theme}
                  allowNone
                  noneLabel="윤곽선 없음"
                  onPick={(c) => {
                    close();
                    setStyle((s) => (s.border = c ? { width: s.border?.width ?? 2, color: c, style: s.border?.style ?? "solid" } : undefined));
                  }}
                />
                <MenuSeparator />
                <MenuHeader>두께</MenuHeader>
                {[1, 2, 4, 6, 8, 12].map((w) => (
                  <MenuItem
                    key={w}
                    label={`${w}px`}
                    checked={sel[0]?.style.border?.width === w}
                    onClick={() => {
                      close();
                      setStyle((s) => (s.border = { width: w, color: s.border?.color ?? "#111827", style: s.border?.style ?? "solid" }));
                    }}
                  />
                ))}
                <MenuHeader>대시</MenuHeader>
                {(
                  [
                    ["solid", "실선"],
                    ["dashed", "파선"],
                    ["dotted", "점선"],
                  ] as const
                ).map(([v, label]) => (
                  <MenuItem
                    key={v}
                    label={label}
                    checked={sel[0]?.style.border?.style === v}
                    onClick={() => {
                      close();
                      setStyle((s) => (s.border = { width: s.border?.width ?? 2, color: s.border?.color ?? "#111827", style: v }));
                    }}
                  />
                ))}
              </>
            )}
          </RibbonDropdown>
          <RibbonDropdown size="small" icon={Sparkles} label="도형 효과" disabled={!has}>
            {(close) => (
              <>
                <MenuHeader>그림자</MenuHeader>
                <MenuItem label="그림자 없음" onClick={() => (close(), setStyle((s) => delete s.shadow))} />
                <MenuItem label="부드러운 그림자" onClick={() => (close(), setStyle((s) => (s.shadow = { x: 0, y: 8, blur: 24, spread: 0, color: "#00000040" })))} />
                <MenuItem label="진한 그림자" onClick={() => (close(), setStyle((s) => (s.shadow = { x: 6, y: 6, blur: 0, spread: 0, color: "#000000aa" })))} />
                <MenuHeader>모서리</MenuHeader>
                {[0, 12, 24, 48].map((r) => (
                  <MenuItem key={r} label={r === 0 ? "각진 모서리" : `둥근 모서리 ${r}px`} checked={sel[0]?.style.radius === r} onClick={() => (close(), setStyle((s) => (s.radius = r)))} />
                ))}
                <MenuHeader>투명도</MenuHeader>
                {[1, 0.75, 0.5, 0.25].map((o) => (
                  <MenuItem key={o} label={`${Math.round(o * 100)}%`} checked={sel[0]?.style.opacity === o} onClick={() => (close(), setStyle((s) => (s.opacity = o)))} />
                ))}
              </>
            )}
          </RibbonDropdown>
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="편집">
        <RibbonStack>
          <FindReplace mode="find" icon={Search} />
          <FindReplace mode="replace" icon={Replace} />
          <RibbonButton icon={SquareDashedMousePointer} label="모두 선택" onClick={selectAll} title="모두 선택 (Ctrl+A)" />
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="음성">
        <RibbonDropdown
          size="large"
          split
          icon={listening ? MicOff : Mic}
          label={listening ? "듣는 중…" : "받아쓰기"}
          active={listening}
          title={interim ? `인식 중: ${interim}` : "마이크 음성을 텍스트로 받아씁니다"}
          onClick={() => useDictation.getState().toggle()}
        >
          {(close) => (
            <>
              <MenuHeader>인식 언어</MenuHeader>
              {DICTATION_LANGS.map(([code, name]) => (
                <MenuItem
                  key={code}
                  label={name}
                  checked={dictLang === code}
                  onClick={() => {
                    useDictation.getState().setLang(code);
                    close();
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="디자이너">
        <RibbonButton
          size="large"
          icon={Sparkles}
          label="디자인 제안"
          active={rightPane === "designer"}
          title="현재 슬라이드에 어울리는 레이아웃과 배경을 제안합니다"
          onClick={() => editor().toggleRightPane("designer")}
        />
      </RibbonGroup>
    </>
  );
}

function previewCss(s: Partial<Style>): React.CSSProperties {
  const css: React.CSSProperties = {};
  if (s.fill?.type === "solid") css.background = s.fill.color;
  if (s.fill?.type === "linearGradient") {
    const list = s.fill.stops.map((x) => `${x.color} ${x.offset * 100}%`).join(", ");
    css.background = s.fill.shape === "radial" ? `radial-gradient(circle, ${list})` : `linear-gradient(${s.fill.angle}deg, ${list})`;
  }
  if (s.border) css.border = `${Math.min(s.border.width, 3)}px ${s.border.style} ${s.border.color}`;
  if (s.radius) css.borderRadius = 8;
  if (s.shadow) css.boxShadow = "0 2px 6px rgb(0 0 0 / 0.25)";
  return css;
}

const tab: RibbonTabDef = { id: "home", label: "홈", order: 10, Component: HomeTab };
export default tab;

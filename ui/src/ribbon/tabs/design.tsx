import { useEffect, useState } from "react";
import { EyeOff, Layers, Maximize2, Minimize2, PaintBucket, Paintbrush, Palette, RectangleHorizontal, Sparkles, Type } from "lucide-react";
import { batch } from "../../editor/actions.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { Background, Command, Presentation, Theme } from "../../model.ts";
import { backgroundCss, ensureFontLinks, FONT_PAIRS, fontStack, PALETTES, THEMES } from "../../design/themes.ts";
import { backgroundStylesOf, themeVariantsOf } from "../../design/variants.ts";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGallery, RibbonGroup } from "../components.tsx";
import { AmbientBackgroundGroup, ThreeDGroup } from "../../effects/groups.tsx";
import type { RibbonTabDef } from "../registry.ts";

// 문서 테마 글꼴(CDN)을 항상 불러 둔다 — 캔버스·썸네일·쇼가 같은 글꼴로 보이도록.
// 탭 모듈은 앱 시작 시 즉시 로드되므로(import.meta.glob eager) 여기서 구독한다.
useEditor.subscribe((s) => {
  const f = s.doc?.theme.fonts;
  if (f) ensureFontLinks([f.heading, f.body]);
});

const SIZES = [
  { label: "와이드스크린 (16:9)", width: 1920, height: 1080 },
  { label: "표준 (4:3)", width: 1440, height: 1080 },
];

/** 테마 적용 = 테마 교체 + 슬라이드별 배경 지정 해제 (테마 배경이 보이게), Undo 1단계 */
function applyTheme(doc: Presentation, theme: Theme) {
  const cmds: Command[] = [{ type: "setTheme", theme: structuredClone(theme) }];
  for (const s of doc.slides) if (s.background) cmds.push({ type: "setSlideBackground", slideId: s.id, background: null });
  editor().apply(batch(cmds));
}

const setTheme = (theme: Theme) => editor().apply({ type: "setTheme", theme });

function ThemeCell({ theme }: { theme: Theme }) {
  return (
    <span className="theme-cell" style={{ background: backgroundCss(theme.background), color: theme.colors[0] }}>
      <span className="theme-aa" style={{ fontFamily: fontStack(theme.fonts.heading) }}>
        가Aa
      </span>
      <span className="theme-bars">
        {theme.colors.slice(1, 5).map((c, i) => (
          <i key={i} style={{ background: c }} />
        ))}
      </span>
      <span className="theme-name">{theme.name}</span>
    </span>
  );
}

function DesignTab() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const pane = useEditor((s) => s.rightPane);
  const [pendingSize, setPendingSize] = useState<(typeof SIZES)[number] | null>(null);
  const [applyAllBg, setApplyAllBg] = useState(false);

  // 갤러리 미리 보기용 글꼴
  useEffect(() => ensureFontLinks(THEMES.flatMap((t) => [t.fonts.heading, t.fonts.body])), []);

  const theme = doc?.theme;
  const size = doc?.meta.size;

  const applyBgStyle = (bg: Background) => {
    if (!doc) return;
    if (applyAllBg) {
      editor().apply(
        batch(doc.slides.map((s) => ({ type: "setSlideBackground", slideId: s.id, background: structuredClone(bg) }))),
      );
    } else if (slide) {
      editor().apply({ type: "setSlideBackground", slideId: slide.id, background: structuredClone(bg) });
    }
  };

  return (
    <>
      <RibbonGroup label="테마">
        <RibbonGallery
          items={THEMES}
          itemWidth={92}
          itemHeight={62}
          label="테마 더 보기"
          selected={(t) => !!theme?.name && t.name === theme.name}
          onPick={(t) => doc && applyTheme(doc, t)}
          render={(t) => <ThemeCell theme={t} />}
        />
      </RibbonGroup>
      <RibbonGroup label="적용 범위">
        <RibbonDropdown size="large" icon={Layers} label="변형" disabled={!theme}>
          {(close) =>
            theme && (
              <div className="variant-grid">
                {themeVariantsOf(theme).map((v) => (
                  <button
                    key={v.id}
                    type="button"
                    className="variant-card"
                    title={v.name}
                    onClick={() => {
                      if (doc) applyTheme(doc, v.theme);
                      close();
                    }}
                  >
                    <ThemeCell theme={v.theme} />
                    <span className="variant-label">{v.name}</span>
                  </button>
                ))}
              </div>
            )
          }
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Paintbrush} label="배경 스타일" disabled={!theme || !doc}>
          {(close) =>
            theme && (
              <div className="bg-style-menu">
                <label className="bg-style-all">
                  <input type="checkbox" checked={applyAllBg} onChange={(e) => setApplyAllBg(e.target.checked)} />
                  모든 슬라이드에 적용
                </label>
                <div className="bg-style-grid">
                  {backgroundStylesOf(theme).map((b) => (
                    <button
                      key={b.id}
                      type="button"
                      className="bg-style-swatch"
                      title={b.label}
                      style={{ background: backgroundCss(b.background) }}
                      onClick={() => {
                        applyBgStyle(b.background);
                        close();
                      }}
                    />
                  ))}
                </div>
              </div>
            )
          }
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Palette} label="색" disabled={!theme}>
          {(close) => (
            <>
              <MenuHeader>강조색 세트</MenuHeader>
              {PALETTES.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className="menu-item palette-row"
                  onClick={() => {
                    if (theme) setTheme({ ...theme, colors: [theme.colors[0] ?? "#111827", ...p.accents] });
                    close();
                  }}
                >
                  <span className="palette-chips">
                    {p.accents.map((c, i) => (
                      <i key={i} style={{ background: c }} />
                    ))}
                  </span>
                  <span className="menu-label">{p.name}</span>
                </button>
              ))}
            </>
          )}
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Type} label="글꼴" disabled={!theme}>
          {(close) => (
            <>
              <MenuHeader>제목 / 본문 글꼴</MenuHeader>
              {FONT_PAIRS.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  className={`menu-item font-pair${theme?.fonts.heading.family === p.heading.family && theme?.fonts.body.family === p.body.family ? " is-checked" : ""}`}
                  onMouseEnter={() => ensureFontLinks([p.heading, p.body])}
                  onClick={() => {
                    if (theme) setTheme({ ...theme, fonts: { heading: p.heading, body: p.body } });
                    close();
                  }}
                >
                  <span className="menu-label">
                    <b style={{ fontFamily: fontStack(p.heading) }}>{p.heading.family}</b>
                    <small style={{ fontFamily: fontStack(p.body) }}>{p.body.family}</small>
                  </span>
                </button>
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>
      <RibbonGroup label="사용자 지정">
        <RibbonDropdown size="large" icon={RectangleHorizontal} label="슬라이드 크기" disabled={!doc}>
          {(close) =>
            pendingSize ? (
              <>
                <MenuHeader>{pendingSize.label} — 기존 내용 맞추기</MenuHeader>
                <MenuItem
                  icon={Maximize2}
                  label="최대화 (크기 유지, 가운데 기준으로 옮김)"
                  onClick={() => {
                    editor().apply({ type: "setSlideSize", size: { width: pendingSize.width, height: pendingSize.height }, resize: "clamp" });
                    setPendingSize(null);
                    close();
                  }}
                />
                <MenuItem
                  icon={Minimize2}
                  label="맞춤 확인 (비율대로 줄이거나 늘림)"
                  onClick={() => {
                    editor().apply({ type: "setSlideSize", size: { width: pendingSize.width, height: pendingSize.height }, resize: "scale" });
                    setPendingSize(null);
                    close();
                  }}
                />
                <MenuSeparator />
                <MenuItem label="취소" onClick={() => setPendingSize(null)} />
              </>
            ) : (
              <>
                {SIZES.map((sz) => (
                  <MenuItem
                    key={sz.label}
                    label={`${sz.label} ${sz.width}×${sz.height}`}
                    checked={size?.width === sz.width && size?.height === sz.height}
                    onClick={() => {
                      if (size?.width === sz.width && size?.height === sz.height) return close();
                      setPendingSize(sz);
                    }}
                  />
                ))}
              </>
            )
          }
        </RibbonDropdown>
        <RibbonButton
          size="large"
          icon={PaintBucket}
          label="배경 서식"
          active={pane === "background"}
          disabled={!doc}
          onClick={() => editor().toggleRightPane("background")}
        />
        <HideMasterButton />
      </RibbonGroup>
      <AmbientBackgroundGroup />
      <ThreeDGroup />
      <RibbonGroup label="디자이너">
        <RibbonButton
          size="large"
          icon={Sparkles}
          label="디자인 제안"
          active={pane === "designer"}
          disabled={!doc}
          title="현재 슬라이드에 어울리는 레이아웃과 배경을 제안합니다"
          onClick={() => editor().toggleRightPane("designer")}
        />
      </RibbonGroup>
    </>
  );
}

/** 배경 그래픽 숨기기: 마스터·레이아웃의 개체(로고 등)를 이 슬라이드에서 그리지 않는다 */
function HideMasterButton() {
  const slide = useCurrentSlide();
  const hasMaster = useEditor((s) => !!s.doc?.layouts?.length);
  return (
    <RibbonButton
      icon={EyeOff}
      label="배경 그래픽 숨기기"
      title="슬라이드 마스터와 레이아웃의 개체를 이 슬라이드에서 숨깁니다"
      disabled={!slide || !hasMaster}
      active={!!slide?.hideMaster}
      onClick={() => slide && editor().apply({ type: "setSlideLayout", slideId: slide.id, layout: slide.layout ?? null, hideMaster: !slide.hideMaster })}
    />
  );
}

const tab: RibbonTabDef = { id: "design", label: "디자인", order: 40, Component: DesignTab };
export default tab;

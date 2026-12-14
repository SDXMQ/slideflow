import { useState } from "react";
import {
  Box,
  Calendar,
  Camera,
  ChartColumn,
  CodeXml,
  Disc,
  Hash,
  Image,
  Images,
  Link,
  Monitor,
  MousePointerClick,
  Music,
  Network,
  Omega,
  PanelBottom,
  Plus,
  Repeat,
  Shapes,
  Sigma,
  Smile,
  Table,
  Type,
  Video,
  WandSparkles,
  Play,
  Unlink,
} from "lucide-react";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";
import { TablePicker } from "../insert/TablePicker.tsx";
import { captureScreenshot, insertCameo } from "../../editor/capture.ts";
import { insertModel3d } from "../../editor/model3d.ts";
import { insertCodeBlock } from "../../editor/codeBlock.ts";
import { CODE_TEMPLATES } from "../../editor/codeTemplates.ts";
import { CHART_KINDS, DIAGRAM_LAYOUTS, EQUATION_PRESETS, insertChart, insertDiagram, insertEquation, insertTable } from "../../editor/objects.ts";
import { layoutChoices, slideFor } from "../../editor/layouts.ts";
import { addSlide } from "../../editor/actions.ts";
import { editor, useEditor, useSelectedElements } from "../../editor/store.ts";
import {
  WORDART,
  insertIcon,
  insertMedia,
  insertPicture,
  shapeOfTool,
  pathOfTool,
  pathTool,
  shapeTool,
  insertSymbol,
  insertTextBox,
  insertWordArt,
  normalizeLink,
  setMediaOptions,
  setSelectedLink,
} from "../../editor/insert.ts";
import { ShapeGallery } from "../insert/shapes.tsx";
import { IconPicker } from "../insert/IconPicker.tsx";
import { FooterDialog } from "../insert/FooterDialog.tsx";
import { PhotoAlbumDialog } from "../insert/PhotoAlbumDialog.tsx";
import { ScreenRecordDialog } from "../insert/ScreenRecordDialog.tsx";
import { ZoomDropdown } from "../insert/ZoomDialog.tsx";
import { ActionForm } from "../insert/ActionForm.tsx";


const SYMBOLS: { label: string; chars: string }[] = [
  { label: "수학", chars: "±×÷≠≈≤≥∞√∑∏∫∂∆∇∈∉∩∪⊂⊃∀∃∴∵°′″‰" },
  { label: "그리스 문자", chars: "αβγδεζηθλμνξπρστφχψωΓΔΘΛΞΠΣΦΨΩ" },
  { label: "화살표", chars: "←→↑↓↔↕⇐⇒⇑⇓⇔↗↘↙↖➜" },
  { label: "통화·기타", chars: "₩$€£¥¢©®™§¶†‡•…·※★☆♠♣♥♦✓✔✗✘☐☑○●◎◇◆□■△▲▽▼" },
  { label: "원 문자·괄호", chars: "①②③④⑤⑥⑦⑧⑨⑩「」『』【】〈〉《》" },
];

/** 레이아웃 미리보기 (홈 탭과 같은 LAYOUTS) */
function LayoutThumb({ boxes }: { boxes: ReturnType<typeof layoutChoices>[number]["boxes"] }) {
  return (
    <span className="ins-layout-thumb">
      {boxes.map((b, i) => (
        <span
          key={i}
          className={`ins-layout-box is-${b.kind}`}
          style={{ left: `${b.x * 100}%`, top: `${b.y * 100}%`, width: `${b.w * 100}%`, height: `${b.h * 100}%` }}
        />
      ))}
    </span>
  );
}

export function LinkForm({ initial, onDone }: { initial: string; onDone: () => void }) {
  const [value, setValue] = useState(initial);
  const [err, setErr] = useState<string | null>(null);
  const submit = async () => {
    const url = normalizeLink(value);
    if (!url) return setErr("http(s):// 주소나 mailto: 주소만 쓸 수 있습니다");
    await setSelectedLink(url);
    onDone();
  };
  return (
    <form
      className="ins-link-form"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <MenuHeader>링크 주소</MenuHeader>
      <input
        className="ins-text ins-wide"
        autoFocus
        placeholder="https://example.com 또는 mailto:me@example.com"
        value={value}
        onChange={(e) => {
          setValue(e.target.value);
          setErr(null);
        }}
      />
      {err && <div className="ins-error">{err}</div>}
      <div className="ins-row">
        <button type="submit" className="ins-btn is-primary">
          적용
        </button>
        {initial && (
          <button
            type="button"
            className="ins-btn"
            onClick={async () => {
              await setSelectedLink(null);
              onDone();
            }}
          >
            <Unlink size={14} /> 링크 제거
          </button>
        )}
      </div>
    </form>
  );
}

function InsertTab() {
  const selected = useSelectedElements();
  const hasDoc = useEditor((s) => s.doc !== null);
  const tool = useEditor((s) => s.tool);
  const [footer, setFooter] = useState<null | { focus?: "date" | "number" }>(null);
  const [albumOpen, setAlbumOpen] = useState(false);
  const [screenRecOpen, setScreenRecOpen] = useState(false);

  const texts = selected.filter((e) => e.content.type === "text");
  const media = selected.filter((e) => e.content.type === "video" || e.content.type === "audio");
  const mediaOpt = (key: "autoplay" | "loop") =>
    media.length > 0 && media.every((e) => (e.content.type === "video" || e.content.type === "audio") && e.content.media[key]);
  const currentLink =
    texts.flatMap((e) => (e.content.type === "text" ? e.content.paragraphs.flatMap((p) => p.runs) : [])).find((r) => r.link)?.link ?? "";

  return (
    <>
      <RibbonGroup label="슬라이드">
        <RibbonDropdown
          size="large"
          icon={Plus}
          label="새 슬라이드"
          split
          disabled={!hasDoc}
          onClick={() => addSlide(slideFor(editor().doc))}
        >
          {(close) => (
            <div className="ins-layout-grid">
              {layoutChoices(editor().doc).map((l) => (
                <button
                  key={l.id}
                  type="button"
                  className="ins-layout-item"
                  onClick={() => {
                    close();
                    void addSlide(slideFor(editor().doc, l.id));
                  }}
                >
                  <LayoutThumb boxes={l.boxes} />
                  <span>{l.name}</span>
                </button>
              ))}
            </div>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="표">
        <RibbonDropdown size="large" icon={Table} label="표" disabled={!hasDoc}>
          {(close) => (
            <TablePicker
              onPick={(r, c) => {
                close();
                void insertTable(r, c);
              }}
            />
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="이미지">
        <RibbonButton size="large" icon={Image} label="그림" disabled={!hasDoc} title="이 PC의 그림 파일 삽입" onClick={insertPicture} />
        <RibbonButton size="large" icon={Images} label="사진 앨범" disabled={!hasDoc} title="여러 그림으로 새 슬라이드 묶음 만들기" onClick={() => setAlbumOpen(true)} />
        <RibbonButton size="large" icon={Monitor} label="스크린샷" disabled={!hasDoc} title="화면이나 앱 창을 캡처해 그림으로 삽입" onClick={() => void captureScreenshot()} />
      </RibbonGroup>

      <RibbonGroup label="일러스트레이션">
        <RibbonDropdown size="large" icon={Shapes} label="도형" disabled={!hasDoc}>
          {(close) => (
            <ShapeGallery
              current={shapeOfTool(tool) ?? undefined}
              onPick={(kind) => {
                close();
                // 고른 뒤 슬라이드에서 끌어서 그린다 (클릭하면 기본 크기)
                editor().setTool(shapeTool(kind));
              }}
              currentPath={pathOfTool(tool)}
              onPickPath={(kind) => {
                close();
                editor().setTool(pathTool(kind));
              }}
            />
          )}
        </RibbonDropdown>
        <RibbonDropdown size="large" icon={Smile} label="아이콘" disabled={!hasDoc}>
          {(close) => (
            <IconPicker
              onPick={(name, nodes) => {
                close();
                void insertIcon(name, nodes);
              }}
            />
          )}
        </RibbonDropdown>
        <RibbonStack>
            <RibbonButton icon={Box} label="3D 모델" disabled={!hasDoc} title="glb·gltf·obj·stl 파일 넣기 (슬라이드 쇼에서 돌려 볼 수 있음)" onClick={() => void insertModel3d()} />
            <RibbonDropdown icon={Network} label="다이어그램" disabled={!hasDoc} title="프로세스·주기·조직도 같은 도해 삽입">
              {(close) =>
                DIAGRAM_LAYOUTS.map((l) => (
                  <MenuItem
                    key={l.layout}
                    label={l.name}
                    onClick={() => {
                      close();
                      void insertDiagram(l.layout);
                    }}
                  />
                ))
              }
            </RibbonDropdown>
          <RibbonDropdown icon={ChartColumn} label="차트" disabled={!hasDoc}>
            {(close) =>
              CHART_KINDS.map((k) => (
                <MenuItem
                  key={k.kind}
                  label={k.name}
                  onClick={() => {
                    close();
                    void insertChart(k.kind);
                  }}
                />
              ))
            }
          </RibbonDropdown>
        </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="링크">
        <RibbonDropdown
          size="large"
          icon={Link}
          label="링크"
          disabled={texts.length === 0}
          title={texts.length ? "선택한 텍스트 상자에 링크 설정" : "링크를 넣을 텍스트 상자를 먼저 선택하세요"}
        >
          {(close) => <LinkForm initial={currentLink} onDone={close} />}
        </RibbonDropdown>
        <ZoomDropdown />
        <RibbonDropdown
          size="large"
          icon={MousePointerClick}
          label="동작"
          disabled={selected.length === 0}
          title={selected.length ? "선택한 개체를 누르거나 마우스를 올리면 슬라이드 이동·웹 주소 열기" : "동작을 넣을 개체를 먼저 선택하세요"}
        >
          {(close) => <ActionForm elements={selected} onDone={close} />}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="텍스트">
        <RibbonDropdown
          size="large"
          icon={Type}
          label="텍스트 상자"
          split
          active={tool === "textbox"}
          disabled={!hasDoc}
          title="텍스트 상자 그리기 (슬라이드를 클릭하거나 끌기, Esc 취소)"
          onClick={() => editor().setTool(tool === "textbox" ? "select" : "textbox")}
        >
          {(close) => (
            <>
              <MenuItem
                icon={Type}
                label="텍스트 상자 그리기"
                onClick={() => {
                  close();
                  editor().setTool("textbox");
                }}
              />
              <MenuItem
                icon={Plus}
                label="슬라이드 가운데에 바로 삽입"
                onClick={() => {
                  close();
                  void insertTextBox();
                }}
              />
            </>
          )}
        </RibbonDropdown>
          <RibbonButton size="large" icon={PanelBottom} label="머리글/바닥글" disabled={!hasDoc} onClick={() => setFooter({})} />
        <RibbonDropdown size="large" icon={WandSparkles} label="텍스트 효과" disabled={!hasDoc} title="꾸민 텍스트 삽입">
          {(close) => (
            <div className="ins-wordart-grid">
              {WORDART.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="ins-wordart-cell"
                  title={p.name}
                  onClick={() => {
                    close();
                    void insertWordArt(p);
                  }}
                >
                  <span style={p.preview}>가A</span>
                </button>
              ))}
            </div>
          )}
        </RibbonDropdown>
          <RibbonStack>
            <RibbonButton icon={Calendar} label="날짜 및 시간" disabled={!hasDoc} onClick={() => setFooter({ focus: "date" })} />
            <RibbonButton icon={Hash} label="슬라이드 번호" disabled={!hasDoc} onClick={() => setFooter({ focus: "number" })} />
          </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="기호">
          <RibbonDropdown size="large" icon={Sigma} label="수식" disabled={!hasDoc} title="LaTeX 로 수식 삽입">
            {(close) => [
              <MenuItem
                key="new"
                label="새 수식"
                onClick={() => {
                  close();
                  void insertEquation("");
                }}
              />,
              ...EQUATION_PRESETS.map(([name, latex]) => (
                <MenuItem
                  key={name}
                  label={name}
                  onClick={() => {
                    close();
                    void insertEquation(latex);
                  }}
                />
              )),
            ]}
          </RibbonDropdown>
        <RibbonDropdown size="large" icon={Omega} label="기호" disabled={!hasDoc} title="선택한 텍스트 상자 끝(없으면 새 텍스트 상자)에 기호 삽입">
          {(close) => (
            <div className="ins-symbols">
              {SYMBOLS.map((g, gi) => (
                <div key={g.label}>
                  {gi > 0 && <MenuSeparator />}
                  <MenuHeader>{g.label}</MenuHeader>
                  <div className="ins-symbol-grid">
                    {Array.from(g.chars).map((ch) => (
                      <button
                        key={ch}
                        type="button"
                        className="ins-symbol-cell"
                        onClick={() => {
                          close();
                          void insertSymbol(ch);
                        }}
                      >
                        {ch}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="미디어">
        <RibbonButton size="large" icon={Video} label="비디오" disabled={!hasDoc} title="이 PC의 비디오 파일 삽입" onClick={() => insertMedia("video")} />
        <RibbonButton size="large" icon={Music} label="오디오" disabled={!hasDoc} title="이 PC의 오디오 파일 삽입" onClick={() => insertMedia("audio")} />
        <RibbonButton size="large" icon={Disc} label="화면 녹화" disabled={!hasDoc} title="화면을 녹화해 비디오로 삽입" onClick={() => setScreenRecOpen(true)} />
        <RibbonButton size="large" icon={Camera} label="카메오" disabled={!hasDoc} title="발표자 카메라 피드 삽입" onClick={() => void insertCameo("ellipse")} />
          <RibbonStack>
            <RibbonButton
              icon={Play}
              label="자동 재생"
              title="슬라이드 쇼에서 슬라이드가 나타나면 자동 재생"
              disabled={media.length === 0}
              active={mediaOpt("autoplay")}
              onClick={() => setMediaOptions({ autoplay: !mediaOpt("autoplay") })}
            />
            <RibbonButton
              icon={Repeat}
              label="반복 재생"
              disabled={media.length === 0}
              active={mediaOpt("loop")}
              onClick={() => setMediaOptions({ loop: !mediaOpt("loop") })}
            />
          </RibbonStack>
      </RibbonGroup>

      <RibbonGroup label="코드">
        <RibbonDropdown size="large" icon={CodeXml} label="코드 블록" disabled={!hasDoc} title="HTML·CSS·JS 로 만든 움직이는 개체 삽입 (three.js·p5.js·물리 등 라이브러리 선택)">
          {(close) => (
            <>
              <MenuHeader>템플릿으로 시작</MenuHeader>
              {CODE_TEMPLATES.map((t) => (
                <MenuItem
                  key={t.id}
                  label={t.label}
                  onClick={() => {
                    close();
                    void insertCodeBlock(t.id);
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      {footer && <FooterDialog focus={footer.focus} onClose={() => setFooter(null)} />}
      {albumOpen && <PhotoAlbumDialog onClose={() => setAlbumOpen(false)} />}
      {screenRecOpen && <ScreenRecordDialog mode="screen" onClose={() => setScreenRecOpen(false)} />}
    </>
  );
}

const tab: RibbonTabDef = { id: "insert", label: "삽입", order: 20, Component: InsertTab };
export default tab;

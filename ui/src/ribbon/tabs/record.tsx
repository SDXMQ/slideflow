import { useState } from "react";
import { Camera, Disc, Eraser, Film, FileVideo, ImagePlay, Mic, Monitor, Play, SquarePlay } from "lucide-react";
import { batch } from "../../editor/actions.ts";
import { captureScreenshot, insertCameo } from "../../editor/capture.ts";
import { buildNarrationClearCommands, isNarrationElement } from "../../editor/captureUtils.ts";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import { openBackstage } from "../../shell/backstage.ts";
import { useShowRecord } from "../../slideshow/ShowRecorder.tsx";
import { ScreenRecordDialog } from "../insert/ScreenRecordDialog.tsx";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 녹음/녹화 탭: 슬라이드 쇼 녹화, 녹화 지우기, 카메오, 화면 녹화, 스크린샷, 오디오 녹음, 비디오/GIF 내보내기 */
function RecordTab() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const [recDialog, setRecDialog] = useState<"screen" | "audio" | null>(null);

  const hasDoc = !!doc;
  const timedCount = doc?.slides.filter((s) => s.transition.advanceAfterMs != null).length ?? 0;
  const narrationCount = doc?.slides.reduce((n, s) => n + s.elements.filter(isNarrationElement).length, 0) ?? 0;
  const anyRecorded = timedCount > 0 || narrationCount > 0;

  const clearRecorded = (slideIds: string[], timings: boolean, narration: boolean) => {
    if (!doc) return;
    const cmds = buildNarrationClearCommands(doc, slideIds, { timings, narration });
    if (cmds.length) void editor().apply(cmds.length === 1 ? cmds[0] : batch(cmds));
  };

  return (
    <>
      <RibbonGroup label="녹화">
        <RibbonButton
          size="large"
          icon={Play}
          label="처음부터 녹화"
          disabled={!hasDoc}
          title="처음 슬라이드부터 발표하며 시간과 음성을 녹화합니다"
          onClick={() => useShowRecord.getState().startShowRecord("start")}
        />
        <RibbonButton
          size="large"
          icon={SquarePlay}
          label="현재부터 녹화"
          disabled={!hasDoc}
          title="현재 슬라이드부터 발표하며 시간과 음성을 녹화합니다"
          onClick={() => useShowRecord.getState().startShowRecord("current")}
        />
      </RibbonGroup>

      <RibbonGroup label="편집">
        <RibbonDropdown size="large" icon={Eraser} label="녹화 지우기" disabled={!anyRecorded}>
          {(close) => (
            <>
              <MenuHeader>타이밍 · 음성 설명 지우기</MenuHeader>
              <MenuItem
                label="현재 슬라이드의 시간 지우기"
                disabled={!slide || slide.transition.advanceAfterMs == null}
                onClick={() => {
                  close();
                  if (slide) clearRecorded([slide.id], true, false);
                }}
              />
              <MenuItem
                label="모든 슬라이드의 시간 지우기"
                disabled={!timedCount}
                onClick={() => {
                  close();
                  if (doc) clearRecorded(doc.slides.map((s) => s.id), true, false);
                }}
              />
              <MenuSeparator />
              <MenuItem
                label="현재 슬라이드의 음성 설명 지우기"
                disabled={!slide || !slide.elements.some(isNarrationElement)}
                onClick={() => {
                  close();
                  if (slide) clearRecorded([slide.id], false, true);
                }}
              />
              <MenuItem
                label="모든 슬라이드의 음성 설명 지우기"
                disabled={!narrationCount}
                onClick={() => {
                  close();
                  if (doc) clearRecorded(doc.slides.map((s) => s.id), false, true);
                }}
              />
              <MenuSeparator />
              <MenuItem
                label="모든 녹화 시간 및 음성 설명 지우기"
                onClick={() => {
                  close();
                  if (doc) clearRecorded(doc.slides.map((s) => s.id), true, true);
                }}
              />
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>

      <RibbonGroup label="자동 재생 · 캡처">
        <RibbonDropdown size="large" icon={Camera} label="카메오" disabled={!hasDoc} title="슬라이드에 발표자 실시간 카메라 프레임을 넣습니다">
          {(close) => (
            <>
              <MenuHeader>카메라 모양</MenuHeader>
              <MenuItem
                label="원형 (기본)"
                onClick={() => {
                  close();
                  void insertCameo("ellipse");
                }}
              />
              <MenuItem
                label="둥근 사각형"
                onClick={() => {
                  close();
                  void insertCameo("roundRect");
                }}
              />
              <MenuItem
                label="사각형"
                onClick={() => {
                  close();
                  void insertCameo("rect");
                }}
              />
            </>
          )}
        </RibbonDropdown>
        <RibbonButton
          size="large"
          icon={Disc}
          label="화면 녹화"
          disabled={!hasDoc}
          title="화면이나 앱 창을 녹화해 비디오로 슬라이드에 넣습니다"
          onClick={() => setRecDialog("screen")}
        />
        <RibbonButton
          size="large"
          icon={Monitor}
          label="스크린샷"
          disabled={!hasDoc}
          title="열린 화면이나 창을 1장 캡처해 그림으로 넣습니다"
          onClick={() => void captureScreenshot()}
        />
        <RibbonButton
          size="large"
          icon={Mic}
          label="오디오"
          disabled={!hasDoc}
          title="마이크 음성을 녹음해 오디오 개체로 넣습니다"
          onClick={() => setRecDialog("audio")}
        />
      </RibbonGroup>

      <RibbonGroup label="저장">
        <RibbonButton
          size="large"
          icon={FileVideo}
          label="비디오로 내보내기"
          disabled={!hasDoc}
          title="프레젠테이션을 WebM 비디오 파일로 내보냅니다"
          onClick={() => openBackstage("file", "export")}
        />
        <RibbonButton
          size="large"
          icon={ImagePlay}
          label="GIF로 내보내기"
          disabled={!hasDoc}
          title="슬라이드를 애니메이션 GIF로 내보냅니다"
          onClick={() => openBackstage("file", "export")}
        />
        <span className="rb-hint" style={{ alignSelf: "center", padding: "0 6px" }}>
          <Film size={12} style={{ verticalAlign: "-2px" }} /> 시간 {timedCount}장 · 설명 {narrationCount}개
        </span>
      </RibbonGroup>

      {recDialog && <ScreenRecordDialog mode={recDialog} onClose={() => setRecDialog(null)} />}
    </>
  );
}

const tab: RibbonTabDef = { id: "record", label: "녹음/녹화", order: 72, Component: RecordTab };
export default tab;

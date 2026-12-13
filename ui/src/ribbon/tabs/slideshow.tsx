import { useState } from "react";
import {
  Captions,
  Clock,
  EyeOff,
  ListVideo,
  Maximize,
  MonitorPlay,
  MonitorSmartphone,
  PenTool,
  Play,
  RectangleHorizontal,
  Repeat,
  Settings2,
  SlidersHorizontal,
  SquarePlay,
} from "lucide-react";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import type { ShowSettings } from "../../model.ts";
import { CustomShowDialog } from "../../slideshow/CustomShowDialog.tsx";
import { RehearseGroup } from "../../slideshow/Rehearsal.tsx";
import { ShowSetupDialog } from "../../slideshow/ShowSetupDialog.tsx";
import { normalizeShowSettings } from "../../slideshow/showConfig.ts";
import { useShowPrefs } from "../../slideshow/showPrefs.ts";
import { MenuHeader, MenuItem, MenuSeparator, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 슬라이드 쇼 탭: 시작, 사용자 지정 쇼, 쇼 설정, 슬라이드 숨기기, 모니터, 자막 */
function SlideShowTab() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const presenter = useShowPrefs((s) => s.presenter);
  const secondScreen = useShowPrefs((s) => s.secondScreen);
  const captions = useShowPrefs((s) => s.captions);
  const captionLang = useShowPrefs((s) => s.captionLang);
  const captionPos = useShowPrefs((s) => s.captionPos);
  const [setupOpen, setSetupOpen] = useState(false);
  const [customOpen, setCustomOpen] = useState(false);

  const loop = doc?.show?.loopUntilEsc ?? false;
  const tools = doc?.show?.tools ?? true;
  const useTimings = doc?.show?.useTimings !== false;
  const showMediaControls = doc?.show?.showMediaControls !== false;
  const customShows = doc?.show?.customShows ?? [];

  const toggleHidden = () => {
    if (slide) editor().apply({ type: "setSlideHidden", slideId: slide.id, hidden: !slide.hidden });
  };
  const setShow = (patch: Partial<ShowSettings>) => {
    const show = normalizeShowSettings(doc?.show ?? { loopUntilEsc: false }, patch, doc?.slides.length ?? 1);
    editor().apply({ type: "setShowSettings", show });
  };

  return (
    <>
      <RibbonGroup label="슬라이드 쇼 시작">
        <RibbonButton size="large" icon={Play} label="처음부터" title="처음부터 (F5)" disabled={!doc} onClick={() => editor().startShow("start")} />
        <RibbonButton
          size="large"
          icon={SquarePlay}
          label="현재 슬라이드부터"
          title="현재 슬라이드부터 (Shift+F5)"
          disabled={!doc}
          onClick={() => editor().startShow("current")}
        />
        <RibbonDropdown size="large" icon={ListVideo} label="사용자 지정 쇼" title="슬라이드 일부만 골라 구성한 쇼를 실행하거나 재구성합니다" disabled={!doc}>
          {(close) => (
            <>
              <MenuHeader>사용자 지정 쇼</MenuHeader>
              {customShows.length === 0 ? (
                <div className="media-bm-empty">등록된 쇼가 없습니다</div>
              ) : (
                customShows.map((cs) => (
                  <MenuItem
                    key={cs.id}
                    icon={Play}
                    label={cs.name}
                    hint={`${cs.slideIds.length}장`}
                    onClick={() => {
                      close();
                      editor().startShow("start", cs.id);
                    }}
                  />
                ))
              )}
              <MenuSeparator />
              <MenuItem
                icon={Settings2}
                label="사용자 지정 쇼 재구성…"
                onClick={() => {
                  close();
                  setCustomOpen(true);
                }}
              />
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>
      <RehearseGroup />
      <RibbonGroup label="설정">
        <RibbonButton
          size="large"
          icon={Settings2}
          label="쇼 설정"
          title="쇼 형식(발표자·창·키오스크), 슬라이드 범위, 보기 옵션을 설정합니다"
          disabled={!doc}
          onClick={() => setSetupOpen(true)}
        />
        <RibbonButton
          size="large"
          icon={EyeOff}
          label="슬라이드 숨기기"
          title="쇼와 내보낸 HTML 에서 이 슬라이드를 건너뜁니다"
          active={!!slide?.hidden}
          disabled={!slide}
          onClick={toggleHidden}
        />
        <RibbonStack>
          <RibbonButton
            icon={Clock}
            label="시간 사용"
            title="녹화·예행 연습한 슬라이드 자동 넘김 시간을 사용합니다"
            active={useTimings}
            disabled={!doc}
            onClick={() => setShow({ useTimings: !useTimings })}
          />
          <RibbonButton
            icon={SlidersHorizontal}
            label="미디어 컨트롤 표시"
            title="슬라이드 쇼 중 비디오·오디오 아래에 재생 막대를 표시합니다"
            active={showMediaControls}
            disabled={!doc}
            onClick={() => setShow({ showMediaControls: !showMediaControls })}
          />
          <RibbonButton
            icon={PenTool}
            label="발표 도구"
            title="레이저·펜·검은 화면·모든 슬라이드 보기"
            active={tools}
            disabled={!doc}
            onClick={() => setShow({ tools: !tools })}
          />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label="모니터">
        <RibbonStack>
          <RibbonButton
            icon={MonitorPlay}
            label="발표자 보기 사용"
            title="쇼 화면을 현재 슬라이드·다음 슬라이드·노트·타이머로 나눕니다"
            active={presenter}
            onClick={() => useShowPrefs.getState().setPresenter(!presenter)}
          />
          <RibbonButton
            icon={MonitorSmartphone}
            label="두 번째 모니터"
            title="모니터가 둘 이상이면 쇼를 다른 모니터에 띄우고 이 창은 발표자 보기로 씁니다"
            active={secondScreen}
            onClick={() => useShowPrefs.getState().setSecondScreen(!secondScreen)}
          />
          <RibbonButton
            icon={Repeat}
            label="반복 재생"
            title="Esc 키를 누를 때까지 계속 실행"
            active={loop}
            disabled={!doc}
            onClick={() => setShow({ loopUntilEsc: !loop })}
          />
        </RibbonStack>
      </RibbonGroup>
      <RibbonGroup label="자막">
        <RibbonButton
          size="large"
          icon={Captions}
          label="항상 자막 사용"
          title="슬라이드 쇼 중 음성 인식 실시간 자막을 화면에 표시합니다"
          active={captions}
          onClick={() => useShowPrefs.getState().setCaptions(!captions)}
        />
        <RibbonDropdown size="large" icon={SlidersHorizontal} label="자막 설정">
          {(close) => (
            <>
              <MenuHeader>자막 위치</MenuHeader>
              <MenuItem
                icon={RectangleHorizontal}
                label="아래쪽 (기본)"
                checked={captionPos === "bottom"}
                onClick={() => {
                  useShowPrefs.getState().setCaptionPos("bottom");
                  close();
                }}
              />
              <MenuItem
                icon={Maximize}
                label="위쪽"
                checked={captionPos === "top"}
                onClick={() => {
                  useShowPrefs.getState().setCaptionPos("top");
                  close();
                }}
              />
              <MenuSeparator />
              <MenuHeader>음성 언어</MenuHeader>
              {[
                ["ko-KR", "한국어 (ko-KR)"],
                ["en-US", "영어 (en-US)"],
                ["ja-JP", "일본어 (ja-JP)"],
              ].map(([code, label]) => (
                <MenuItem
                  key={code}
                  label={label}
                  checked={captionLang === code}
                  onClick={() => {
                    useShowPrefs.getState().setCaptionLang(code);
                    close();
                  }}
                />
              ))}
            </>
          )}
        </RibbonDropdown>
      </RibbonGroup>
      {setupOpen && <ShowSetupDialog onClose={() => setSetupOpen(false)} />}
      {customOpen && <CustomShowDialog onClose={() => setCustomOpen(false)} />}
    </>
  );
}

const tab: RibbonTabDef = { id: "slideshow", label: "슬라이드 쇼", order: 70, Component: SlideShowTab };
export default tab;

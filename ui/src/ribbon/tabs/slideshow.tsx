import { EyeOff, Maximize, MonitorPlay, Play, RectangleHorizontal, Repeat, Settings2, SquarePlay } from "lucide-react";
import { editor, useCurrentSlide, useEditor } from "../../editor/store.ts";
import { useShowPrefs } from "../../slideshow/showPrefs.ts";
import { MenuHeader, MenuItem, RibbonButton, RibbonDropdown, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 슬라이드 쇼 탭: 시작, 쇼 설정(반복), 슬라이드 숨기기, 발표자 보기 */
function SlideShowTab() {
  const doc = useEditor((s) => s.doc);
  const slide = useCurrentSlide();
  const presenter = useShowPrefs((s) => s.presenter);
  const loop = doc?.show?.loopUntilEsc ?? false;
  const fit = doc?.show?.fit ?? "letterbox";

  const toggleHidden = () => {
    if (slide) editor().apply({ type: "setSlideHidden", slideId: slide.id, hidden: !slide.hidden });
  };
  const setLoop = (v: boolean) => editor().apply({ type: "setShowSettings", show: { ...(doc?.show ?? { loopUntilEsc: false }), loopUntilEsc: v } });
  const setFit = (v: "letterbox" | "fill") => editor().apply({ type: "setShowSettings", show: { ...(doc?.show ?? { loopUntilEsc: false }), fit: v } });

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
      </RibbonGroup>
      <RibbonGroup label="설정" advanced>
        <RibbonDropdown size="large" icon={Settings2} label="쇼 설정" disabled={!doc}>
          {(close) => (
            <>
              <MenuHeader>보기 옵션</MenuHeader>
              <MenuItem
                icon={Repeat}
                label="Esc 키를 누를 때까지 계속 실행"
                checked={loop}
                onClick={() => {
                  setLoop(!loop);
                  close();
                }}
              />
              <MenuItem
                icon={MonitorPlay}
                label="발표자 보기 사용"
                checked={presenter}
                onClick={() => {
                  useShowPrefs.getState().setPresenter(!presenter);
                  close();
                }}
              />
              <MenuHeader>화면비가 다른 화면</MenuHeader>
              <MenuItem
                icon={RectangleHorizontal}
                label="슬라이드 비율 유지 (검은 여백)"
                checked={fit === "letterbox"}
                onClick={() => {
                  setFit("letterbox");
                  close();
                }}
              />
              <MenuItem
                icon={Maximize}
                label="화면 채우기 (요소는 위치 기준대로)"
                checked={fit === "fill"}
                onClick={() => {
                  setFit("fill");
                  close();
                }}
              />
            </>
          )}
        </RibbonDropdown>
        <RibbonButton
          size="large"
          icon={EyeOff}
          label="슬라이드 숨기기"
          title="쇼와 내보낸 HTML 에서 이 슬라이드를 건너뜁니다"
          active={!!slide?.hidden}
          disabled={!slide}
          onClick={toggleHidden}
        />
      </RibbonGroup>
      <RibbonGroup label="모니터" advanced>
        <RibbonStack>
          <RibbonButton
            icon={MonitorPlay}
            label="발표자 보기 사용"
            title="쇼 화면을 현재 슬라이드·다음 슬라이드·노트·타이머로 나눕니다"
            active={presenter}
            onClick={() => useShowPrefs.getState().setPresenter(!presenter)}
          />
          <RibbonButton icon={Repeat} label="반복 재생" title="Esc 키를 누를 때까지 계속 실행" active={loop} disabled={!doc} onClick={() => setLoop(!loop)} />
        </RibbonStack>
      </RibbonGroup>
    </>
  );
}

const tab: RibbonTabDef = { id: "slideshow", label: "슬라이드 쇼", order: 70, Component: SlideShowTab };
export default tab;

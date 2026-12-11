import { Boxes, Braces, Palette, Code2, FileArchive, FileCode2, Frame, LayoutPanelLeft, Monitor, MonitorSmartphone, MousePointerClick, Smartphone, Tablet, Tags } from "lucide-react";
import { showViewport, useViewport, VIEWPORT_LABEL, type Viewport } from "../../editor/breakpoint.ts";
import { insertFrame, wrapInFrame } from "../../editor/autolayout.ts";
import { exportSite } from "../../editor/file.ts";
import { useEditor } from "../../editor/store.ts";
import { RibbonButton, RibbonGroup, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/**
 * 개발 탭 (프론트엔드 모드 전용): 웹 개발자가 쓰는 기능을 모은다.
 * 요소 속성(id·클래스·CSS), 문서 스타일시트, 코드 보기, 웹사이트(.zip) 내보내기.
 */
function DeveloperTab() {
  const rightPane = useEditor((s) => s.rightPane);
  const toggleRightPane = useEditor((s) => s.toggleRightPane);
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const viewport = useViewport((v) => v.viewport);
  const screen = (v: Viewport, icon: typeof Braces) => (
    <RibbonButton icon={icon} label={VIEWPORT_LABEL[v]} title={`${VIEWPORT_LABEL[v]} 화면으로 미리보기`} active={viewport === v} onClick={() => void showViewport(v)} />
  );
  const pane = (id: string, icon: typeof Braces, label: string, title: string) => (
    <RibbonButton size="large" icon={icon} label={label} title={title} active={rightPane === id} onClick={() => toggleRightPane(id)} />
  );
  return (
    <>
      <RibbonGroup label="요소">
        {pane("web", Tags, "요소 속성", hasSelection ? "선택한 개체의 HTML id·클래스·CSS" : "개체를 선택한 뒤 id·클래스·CSS 를 정합니다")}
      </RibbonGroup>
      <RibbonGroup label="오토 레이아웃">
        <RibbonButton size="large" icon={Frame} label="프레임" title="빈 오토 레이아웃 프레임(flex)을 넣습니다" onClick={() => void insertFrame("row")} />
        <RibbonButton size="large" icon={LayoutPanelLeft} label="프레임으로 묶기" title="선택한 개체를 오토 레이아웃 프레임으로 묶습니다" disabled={!hasSelection} onClick={() => void wrapInFrame()} />
        {pane("autolayout", LayoutPanelLeft, "레이아웃 설정", "방향·간격·정렬·여백·크기 방식")}
      </RibbonGroup>
      <RibbonGroup label="컴포넌트">
        {pane("components", Boxes, "컴포넌트", "재사용 컴포넌트 만들기·인스턴스 넣기")}
      </RibbonGroup>
      <RibbonGroup label="반응형">
        <RibbonStack>
          {screen("desktop", Monitor)}
          {screen("tablet", Tablet)}
          {screen("mobile", Smartphone)}
        </RibbonStack>
        {pane("responsive", MonitorSmartphone, "반응형 설정", "태블릿·모바일 화면 크기와 개체별 재정의")}
      </RibbonGroup>
      <RibbonGroup label="스타일">
        {pane("tokens", Palette, "디자인 토큰", "색·글꼴·간격 변수 (CSS 변수로 내보내기)")}
        {pane("stylesheet", Braces, "스타일시트", "문서 전체에 적용할 CSS")}
      </RibbonGroup>
      <RibbonGroup label="인터랙션">
        {pane("interaction", MousePointerClick, "인터랙션", "누르거나 마우스를 올렸을 때 할 일 (슬라이드 이동·링크·스크립트)")}
        {pane("script", FileCode2, "스크립트", "내보낸 웹의 js/app.js (SlideFlow.on 으로 동작 함수 등록)")}
      </RibbonGroup>
      <RibbonGroup label="코드">
        {pane("code", Code2, "코드 보기", "선택한 개체나 현재 슬라이드의 HTML·CSS")}
      </RibbonGroup>
      <RibbonGroup label="내보내기">
        <RibbonButton size="large" icon={FileArchive} label="웹사이트 (.zip)" title="HTML·CSS·JS·에셋을 나눈 zip 으로 내보냅니다" onClick={() => void exportSite()} />
      </RibbonGroup>
    </>
  );
}


const tab: RibbonTabDef = { id: "developer", label: "개발", order: 90, level: "frontend", Component: DeveloperTab };
export default tab;

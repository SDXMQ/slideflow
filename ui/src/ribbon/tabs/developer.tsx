import { Braces, Code2, FileArchive, Tags } from "lucide-react";
import { exportSite } from "../../editor/file.ts";
import { useEditor } from "../../editor/store.ts";
import { RibbonButton, RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/**
 * 개발 탭 (고급 모드 전용): 웹 개발자가 쓰는 기능을 모은다.
 * 요소 속성(id·클래스·CSS), 문서 스타일시트, 코드 보기, 웹사이트(.zip) 내보내기.
 */
function DeveloperTab() {
  const rightPane = useEditor((s) => s.rightPane);
  const toggleRightPane = useEditor((s) => s.toggleRightPane);
  const hasSelection = useEditor((s) => s.selection.length > 0);
  const pane = (id: string, icon: typeof Braces, label: string, title: string) => (
    <RibbonButton size="large" icon={icon} label={label} title={title} active={rightPane === id} onClick={() => toggleRightPane(id)} />
  );
  return (
    <>
      <RibbonGroup label="요소">
        {pane("web", Tags, "요소 속성", hasSelection ? "선택한 개체의 HTML id·클래스·CSS" : "개체를 선택한 뒤 id·클래스·CSS 를 정합니다")}
      </RibbonGroup>
      <RibbonGroup label="스타일">
        {pane("stylesheet", Braces, "스타일시트", "문서 전체에 적용할 CSS")}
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


const tab: RibbonTabDef = { id: "developer", label: "개발", order: 90, level: "advanced", Component: DeveloperTab };
export default tab;

import type { RibbonTabDef } from "../registry.ts";

/** 파일 (백스테이지): 새로 만들기/열기/저장/내보내기. 셸 담당 */
function FileTab({ onClose }: { onClose: () => void }) {
  return (
    <div className="backstage-body">
      <button type="button" className="backstage-back" onClick={onClose}>
        ← 돌아가기
      </button>
      <p className="placeholder">파일 기능은 준비 중입니다.</p>
    </div>
  );
}

const tab: RibbonTabDef = { id: "file", label: "파일", order: 0, backstage: true, Component: FileTab as RibbonTabDef["Component"] };
export default tab;

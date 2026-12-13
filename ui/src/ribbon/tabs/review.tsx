import { Accessibility, MessageSquare, SpellCheck, TextSearch } from "lucide-react";
import { editor, useEditor } from "../../editor/store.ts";
import { nextSpellTarget, PROOFING_LANGS, useProofing } from "../../editor/proofing.ts";
import { RibbonButton, RibbonGroup, RibbonSelect, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 검토 탭: 언어 교정(맞춤법 검사), 접근성 검사 */

function ProofingGroup() {
  const spellcheck = useProofing((s) => s.spellcheck);
  const lang = useProofing((s) => s.lang);
  const setSpellcheck = useProofing((s) => s.setSpellcheck);
  const setLang = useProofing((s) => s.setLang);
  return (
    <RibbonGroup label="언어 교정">
      <RibbonButton
        size="large"
        icon={TextSearch}
        label="맞춤법 검사"
        title="맞춤법 검사 (F7): 다음 텍스트 개체를 열어 틀린 단어에 밑줄을 보여 줍니다. 밑줄 친 단어를 오른쪽 클릭하면 고칠 단어가 나옵니다"
        onClick={() => void nextSpellTarget()}
      />
      <RibbonStack>
        <RibbonButton
          icon={SpellCheck}
          label="입력할 때 맞춤법 표시"
          active={spellcheck}
          onClick={() => setSpellcheck(!spellcheck)}
          title="텍스트 편집·노트에서 틀린 단어에 빨간 밑줄을 긋습니다"
        />
        <RibbonSelect width={110} title="검사 언어" value={lang} options={PROOFING_LANGS} onChange={setLang} />
      </RibbonStack>
    </RibbonGroup>
  );
}

function AccessibilityGroup() {
  const rightPane = useEditor((s) => s.rightPane);
  return (
    <RibbonGroup label="접근성">
      <RibbonButton
        size="large"
        icon={Accessibility}
        label="접근성 검사"
        active={rightPane === "accessibility"}
        title="대체 텍스트 누락, 읽기 순서, 색 대비 등 장애가 있는 사람이 읽기 어려운 부분을 찾습니다"
        onClick={() => editor().toggleRightPane("accessibility")}
      />
      <RibbonButton
        size="large"
        icon={MessageSquare}
        label="대체 텍스트"
        active={rightPane === "altText"}
        title="선택한 그림이나 차트의 대체 텍스트를 입력하거나 장식용으로 표시합니다"
        onClick={() => editor().toggleRightPane("altText")}
      />
    </RibbonGroup>
  );
}

function ReviewTab() {
  return (
    <>
      <ProofingGroup />
      <AccessibilityGroup />
    </>
  );
}

const tab: RibbonTabDef = { id: "review", label: "검토", order: 75, Component: ReviewTab };
export default tab;

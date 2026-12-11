import { SpellCheck, TextSearch } from "lucide-react";
import { nextSpellTarget, PROOFING_LANGS, useProofing } from "../../editor/proofing.ts";
import { RibbonButton, RibbonGroup, RibbonSelect, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 검토 탭: 언어 교정(맞춤법 검사) */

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

function ReviewTab() {
  return (
    <>
      <ProofingGroup />
    </>
  );
}

const tab: RibbonTabDef = { id: "review", label: "검토", order: 75, Component: ReviewTab };
export default tab;

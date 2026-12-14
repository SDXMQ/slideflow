import { useState } from "react";
import {
  Accessibility,
  ArrowLeft,
  ArrowRight,
  BookOpenText,
  GitCompareArrows,
  Languages,
  MessageSquare,
  MessageSquarePlus,
  SpellCheck,
  TextSearch,
  WholeWord,
} from "lucide-react";
import { editor, useEditor } from "../../editor/store.ts";
import { nextSpellTarget, PROOFING_LANGS, useProofing } from "../../editor/proofing.ts";
import { openLanguagePane } from "../../panes/language.tsx";
import { jumpMemo, openNewMemo } from "../../panes/memos.tsx";
import { CompareDialog } from "../../shell/CompareDialog.tsx";
import { RibbonButton, RibbonGroup, RibbonSelect, RibbonStack } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

/** 검토 탭: 언어 교정(맞춤법 검사), 접근성 검사, 언어 도구, 메모, 비교 */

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

function LanguageGroup() {
  const rightPane = useEditor((s) => s.rightPane);
  return (
    <RibbonGroup label="언어">
      <RibbonButton
        size="large"
        icon={Languages}
        label="번역"
        active={rightPane === "language"}
        title="선택한 텍스트를 한국어·영어로 번역합니다"
        onClick={() => openLanguagePane("translate")}
      />
      <RibbonStack>
        <RibbonButton
          icon={WholeWord}
          label="한글/한자"
          title="단어의 한자 후보를 찾아 바꿉니다"
          onClick={() => openLanguagePane("hanja")}
        />
        <RibbonButton
          icon={BookOpenText}
          label="동의어 사전"
          title="비슷한 표현(유의어)을 찾습니다"
          onClick={() => openLanguagePane("synonyms")}
        />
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

function MemoGroup() {
  const rightPane = useEditor((s) => s.rightPane);
  return (
    <RibbonGroup label="메모">
      <RibbonButton
        size="large"
        icon={MessageSquarePlus}
        label="새 메모"
        title="현재 슬라이드에 새 메모를 추가합니다"
        onClick={openNewMemo}
      />
      <RibbonStack>
        <RibbonButton
          icon={MessageSquare}
          label="메모 표시"
          active={rightPane === "memos"}
          onClick={() => editor().toggleRightPane("memos")}
        />
        <RibbonButton icon={ArrowLeft} label="이전 메모" title="이전 메모로 이동" onClick={() => jumpMemo(-1)} />
        <RibbonButton icon={ArrowRight} label="다음 메모" title="다음 메모로 이동" onClick={() => jumpMemo(1)} />
      </RibbonStack>
    </RibbonGroup>
  );
}

function ReviewTab() {
  const [compareOpen, setCompareOpen] = useState(false);
  return (
    <>
      <ProofingGroup />
      <LanguageGroup />
      <AccessibilityGroup />
      <MemoGroup />
      <RibbonGroup label="비교">
        <RibbonButton
          size="large"
          icon={GitCompareArrows}
          label="비교"
          title="다른 프레젠테이션 파일과 슬라이드를 비교해 변경 내용을 받아들입니다"
          onClick={() => setCompareOpen(true)}
        />
      </RibbonGroup>
      {compareOpen && <CompareDialog onClose={() => setCompareOpen(false)} />}
    </>
  );
}

const tab: RibbonTabDef = { id: "review", label: "검토", order: 75, Component: ReviewTab };
export default tab;

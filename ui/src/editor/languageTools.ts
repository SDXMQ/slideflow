import type { Element, TextContent } from "../model.ts";

/** 텍스트 요소의 전체 평문 추출 */
export function extractElementText(el: Element | null | undefined): string {
  if (!el || el.content.type !== "text") return "";
  return el.content.paragraphs.map((p) => p.runs.map((r) => r.text).join("")).join("\n");
}

/** 텍스트 내용 안에서 특정 단어를 런 서식을 보존한 채 모두 치환 */
export function replaceWordInText(
  tc: TextContent,
  from: string,
  to: string,
): { content: TextContent; replaced: number } {
  const next: TextContent = structuredClone(tc);
  if (!from) return { content: next, replaced: 0 };
  let replaced = 0;
  for (const p of next.paragraphs) {
    for (const r of p.runs) {
      if (!r.text.includes(from)) continue;
      const parts = r.text.split(from);
      replaced += parts.length - 1;
      r.text = parts.join(to);
    }
  }
  return { content: next, replaced };
}

/** 한국어 프레젠테이션·보고서 핵심 유의어 사전 (양방향 검색) */
const SYNONYM_GROUPS: string[][] = [
  ["목표", "목적", "지향점", "과제", "타깃"],
  ["계획", "기획", "전략", "설계", "구상", "방안"],
  ["개선", "향상", "혁신", "보완", "강화", "고도화"],
  ["분석", "검토", "조사", "진단", "평가", "파악"],
  ["결과", "성과", "결실", "산출물", "효과"],
  ["문제", "이슈", "과제", "난제", "장애", "결함"],
  ["해결", "해소", "극복", "개선", "처리", "수습"],
  ["제안", "건의", "제의", "추천", "발의"],
  ["중요", "핵심", "주요", "필수", "중대", "긴요"],
  ["발표", "보고", "설명", "공유", "브리핑"],
  ["협업", "협력", "공조", "연대", "제휴"],
  ["효율", "생산성", "능률", "최적화", "효과성"],
  ["성장", "확대", "증가", "도약", "발전", "신장"],
  ["감소", "축소", "절감", "하락", "완화"],
  ["고객", "사용자", "이용자", "소비자", "클라이언트"],
  ["데이터", "자료", "정보", "수치", "지표"],
  ["일정", "스케줄", "기한", "로드맵", "계획표"],
  ["검증", "확인", "점검", "테스트", "심사"],
  ["기능", "역할", "성능", "특징", "요소"],
  ["구조", "체계", "구성", "틀", "아키텍처"],
  ["변화", "전환", "개편", "변동", "혁신"],
  ["안전", "보안", "안정", "보호", "신뢰"],
  ["속도", "신속", "빠름", "성능", "처리율"],
  ["비용", "예산", "경비", "지출", "투자"],
  ["이익", "수익", "성과", "혜택", "이점"],
  ["위험", "리스크", "위협", "우려", "변동성"],
  ["기준", "원칙", "표준", "규범", "지침"],
  ["비교", "대조", "대비", "대결"],
  ["요약", "정리", "개요", "핵심", "발췌"],
  ["구축", "수립", "마련", "조성", "형성"],
  ["도입", "적용", "채택", "수용", "반영"],
  ["운영", "관리", "유지", "경영", "집행"],
  ["차별화", "특화", "독창성", "경쟁력"],
  ["가능성", "잠재력", "여지", "기회", "전망"],
  ["품질", "수준", "완성도", "우수성"],
  ["접근", "방법", "전략", "수단", "경로"],
  ["지원", "후원", "보조", "도움", "협조"],
  ["지속", "유지", "연장", "계속", "안정화"],
  ["통합", "연동", "결합", "융합", "일원화"],
  ["최신", "신규", "새로운", "최근", "첨단"],
  ["간단", "간결", "명확", "단순", "용이"],
  ["정확", "정밀", "명확", "엄밀", "확실"],
];

/** 유의어 검색 */
export function lookupSynonyms(word: string): string[] {
  const q = word.trim();
  if (!q) return [];
  const hits = new Set<string>();
  for (const grp of SYNONYM_GROUPS) {
    if (grp.some((w) => w === q || w.includes(q))) {
      for (const w of grp) {
        if (w !== q) hits.add(w);
      }
    }
  }
  return [...hits];
}

export interface HanjaEntry {
  hangul: string;
  hanja: string;
  meaning: string;
}

/** 자주 쓰는 한글/한자어 사전 (약 70개) */
const HANJA_DICT: HanjaEntry[] = [
  { hangul: "계획", hanja: "計劃", meaning: "앞으로 할 일의 절차와 방법" },
  { hangul: "목표", hanja: "目標", meaning: "도달하고자 하는 대상" },
  { hangul: "목적", hanja: "目的", meaning: "이루려고 하는 방향" },
  { hangul: "전략", hanja: "戰略", meaning: "목표 달성을 위한 큰 방책" },
  { hangul: "전술", hanja: "戰術", meaning: "세부적인 실행 방법" },
  { hangul: "분석", hanja: "分析", meaning: "사물을 나누어 깊이 따짐" },
  { hangul: "검토", hanja: "檢討", meaning: "사실을 조사하여 따져 봄" },
  { hangul: "개선", hanja: "改善", meaning: "나쁜 것을 고쳐 더 좋게 함" },
  { hangul: "혁신", hanja: "革新", meaning: "묵은 것을 바꾸어 새롭게 함" },
  { hangul: "성과", hanja: "成果", meaning: "이루어 낸 좋은 결과" },
  { hangul: "결과", hanja: "結果", meaning: "어떠한 원인으로 맺어진 결말" },
  { hangul: "효과", hanja: "效果", meaning: "목적에 맞는 좋은 결과" },
  { hangul: "효율", hanja: "效率", meaning: "들인 노력 대비 얻은 결과 비율" },
  { hangul: "생산", hanja: "生産", meaning: "물건이나 가치를 만들어 냄" },
  { hangul: "성장", hanja: "成長", meaning: "규모나 능력이 자라 커짐" },
  { hangul: "발전", hanja: "發展", meaning: "더 높은 단계로 나아감" },
  { hangul: "확장", hanja: "擴張", meaning: "범위나 규모를 넓힘" },
  { hangul: "확대", hanja: "擴大", meaning: "크기나 범위를 크게 함" },
  { hangul: "축소", hanja: "縮小", meaning: "규모나 범위를 줄임" },
  { hangul: "감소", hanja: "減少", meaning: "수나 양이 줄어듦" },
  { hangul: "절감", hanja: "節減", meaning: "아껴서 줄임" },
  { hangul: "협업", hanja: "協業", meaning: "여럿이 힘을 모아 일함" },
  { hangul: "협력", hanja: "協力", meaning: "힘을 합하여 서로 도움" },
  { hangul: "소통", hanja: "疏通", meaning: "막힘없이 뜻이 통함" },
  { hangul: "공유", hanja: "共有", meaning: "함께 가지거나 나눔" },
  { hangul: "보고", hanja: "報告", meaning: "일이나 연구 결과를 알림" },
  { hangul: "발표", hanja: "發表", meaning: "생각이나 결과를 세상에 알림" },
  { hangul: "제안", hanja: "提案", meaning: "의견이나 안건을 내놓음" },
  { hangul: "결론", hanja: "結論", meaning: "끝맺는 판단이나 요약" },
  { hangul: "요약", hanja: "要約", meaning: "중요한 요점만 간추림" },
  { hangul: "개요", hanja: "槪要", meaning: "전체 내용의 대강" },
  { hangul: "현황", hanja: "現況", meaning: "현재의 상황이나 형편" },
  { hangul: "배경", hanja: "背景", meaning: "일이 일어나게 된 뒤의 형편" },
  { hangul: "원인", hanja: "原因", meaning: "어떤 일을 일으키는 근본 요인" },
  { hangul: "해결", hanja: "解決", meaning: "문제를 풀어 처리함" },
  { hangul: "대안", hanja: "代案", meaning: "대신 세우는 안건" },
  { hangul: "방안", hanja: "方案", meaning: "일을 처리할 방법과 계획" },
  { hangul: "기준", hanja: "基準", meaning: "사물의 판단이나 행동의 표준" },
  { hangul: "표준", hanja: "標準", meaning: "일반적인 본보기나 규격" },
  { hangul: "원칙", hanja: "原則", meaning: "근본이 되는 법칙" },
  { hangul: "보안", hanja: "保安", meaning: "위험으로부터 안전하게 지킴" },
  { hangul: "안전", hanja: "安全", meaning: "위험이나 사고 없이 편안함" },
  { hangul: "품질", hanja: "品質", meaning: "물건이나 서비스의 성질과 수준" },
  { hangul: "고객", hanja: "顧客", meaning: "물건을 사거나 서비스를 쓰는 사람" },
  { hangul: "시장", hanja: "市場", meaning: "거래가 이루어지는 영역" },
  { hangul: "경쟁", hanja: "競爭", meaning: "서로 이기려고 다툼" },
  { hangul: "유지", hanja: "維持", meaning: "상태나 수준을 그대로 지킴" },
  { hangul: "관리", hanja: "管理", meaning: "시설이나 일을 맡아 다스림" },
  { hangul: "운영", hanja: "運營", meaning: "조직이나 체제를 굴려 나감" },
  { hangul: "통합", hanja: "統合", meaning: "둘 이상을 하나로 합침" },
  { hangul: "연계", hanja: "連繫", meaning: "서로 이어 관계를 맺음" },
  { hangul: "구축", hanja: "構築", meaning: "체제나 기반을 세워 만듦" },
  { hangul: "도입", hanja: "導入", meaning: "새로운 기술이나 제도를 끌어들임" },
  { hangul: "적용", hanja: "適用", meaning: "법칙이나 기술을 알맞게 씀" },
  { hangul: "검증", hanja: "檢證", meaning: "사실 여부를 검사하여 증명함" },
  { hangul: "평가", hanja: "評價", meaning: "가치나 수준을 헤아려 매김" },
  { hangul: "예산", hanja: "豫算", meaning: "수입과 지출의 미리 짠 계산" },
  { hangul: "비용", hanja: "費用", meaning: "어떤 일에 드는 돈" },
  { hangul: "수익", hanja: "收益", meaning: "사업 등에서 얻은 이익" },
  { hangul: "투자", hanja: "投資", meaning: "이익을 얻기 위해 자본을 댐" },
  { hangul: "일정", hanja: "日程", meaning: "날짜별로 정해진 계획" },
  { hangul: "핵심", hanja: "核心", meaning: "사물이나 문제의 중심 부분" },
  { hangul: "중요", hanja: "重要", meaning: "귀중하고 꼭 필요함" },
  { hangul: "필수", hanja: "必須", meaning: "반드시 있어야 함" },
  { hangul: "주의", hanja: "注意", meaning: "마음을 기울여 조심함" },
  { hangul: "참고", hanja: "參考", meaning: "살펴서 도움을 얻음" },
  { hangul: "비교", hanja: "比較", meaning: "둘 이상을 견주어 봄" },
  { hangul: "차이", hanja: "差異", meaning: "서로 다르고 틀린 점" },
  { hangul: "장점", hanja: "長點", meaning: "다른 것보다 뛰어난 점" },
  { hangul: "단점", hanja: "短點", meaning: "모자라거나 흠이 되는 점" },
];

/** 한글/한자 후보 찾기 */
export function lookupHanja(word: string): { hanja: string; meaning: string }[] {
  const q = word.trim();
  if (!q) return [];
  const exact = HANJA_DICT.filter((e) => e.hangul === q);
  const partial = HANJA_DICT.filter((e) => e.hangul !== q && (e.hangul.includes(q) || q.includes(e.hangul)));
  return [...exact, ...partial].map((e) => ({
    hanja: e.hanja,
    meaning: `${e.hangul} — ${e.meaning}`,
  }));
}

/** 한/영 프레젠테이션 기본 구문·어휘 사전 */
const KO_EN_PAIRS: [string, string][] = [
  ["제목을 입력하세요", "Enter Title"],
  ["부제목을 입력하세요", "Enter Subtitle"],
  ["텍스트를 입력하세요", "Enter Text"],
  ["감사합니다", "Thank you"],
  ["발표 자료", "Presentation"],
  ["핵심 요약", "Executive Summary"],
  ["주요 내용", "Key Highlights"],
  ["기대 효과", "Expected Impact"],
  ["향후 계획", "Next Steps"],
  ["추진 일정", "Roadmap"],
  ["문제 정의", "Problem Statement"],
  ["해결 방안", "Solution"],
  ["목차", "Agenda"],
  ["개요", "Overview"],
  ["배경", "Background"],
  ["목표", "Goal"],
  ["목적", "Objective"],
  ["전략", "Strategy"],
  ["계획", "Plan"],
  ["분석", "Analysis"],
  ["결과", "Result"],
  ["성과", "Performance"],
  ["개선", "Improvement"],
  ["혁신", "Innovation"],
  ["협업", "Collaboration"],
  ["효율", "Efficiency"],
  ["성장", "Growth"],
  ["감소", "Reduction"],
  ["고객", "Customer"],
  ["사용자", "User"],
  ["데이터", "Data"],
  ["일정", "Schedule"],
  ["예산", "Budget"],
  ["비용", "Cost"],
  ["수익", "Revenue"],
  ["품질", "Quality"],
  ["보안", "Security"],
  ["안전", "Safety"],
  ["기능", "Feature"],
  ["구조", "Architecture"],
  ["검토", "Review"],
  ["검증", "Verification"],
  ["승인", "Approval"],
  ["요약", "Summary"],
  ["결론", "Conclusion"],
  ["질의응답", "Q&A"],
  ["참고", "Reference"],
  ["비교", "Comparison"],
  ["차트", "Chart"],
  ["표", "Table"],
  ["슬라이드", "Slide"],
  ["디자인", "Design"],
  ["개발", "Development"],
  ["출시", "Launch"],
  ["기획", "Planning"],
  ["운영", "Operations"],
  ["관리", "Management"],
  ["지원", "Support"],
  ["테스트", "Test"],
  ["접근성", "Accessibility"],
];

/** 오프라인 기본 번역 (한국어 ↔ 영어 핵심 프레젠테이션 어휘/구문 치환) */
export function translateBasic(text: string, dir: "ko-en" | "en-ko"): { text: string; matched: number } {
  if (!text) return { text: "", matched: 0 };
  const pairs = dir === "ko-en" ? KO_EN_PAIRS : KO_EN_PAIRS.map(([k, e]): [string, string] => [e, k]);
  // 긴 구문부터 먼저 치환
  const sorted = [...pairs].sort((a, b) => b[0].length - a[0].length);
  let out = text;
  let matched = 0;
  for (const [src, dst] of sorted) {
    if (dir === "ko-en") {
      if (out.includes(src)) {
        const parts = out.split(src);
        matched += parts.length - 1;
        out = parts.join(dst);
      }
    } else {
      const esc = src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp(esc.includes(" ") ? esc : `\\b${esc}\\b`, "gi");
      out = out.replace(re, () => {
        matched += 1;
        return dst;
      });
    }
  }
  return { text: out, matched };
}

import { CodeXml, Presentation } from "lucide-react";
import { useEditor } from "../editor/store.ts";
import type { UiMode } from "../editor/mode.ts";
import { openBackstage } from "./backstage.ts";

const OPTIONS: { value: UiMode; label: string; icon: typeof Presentation; title: string }[] = [
  { value: "presentation", label: "프레젠테이션 모드", icon: Presentation, title: "슬라이드 제작과 발표에 필요한 기능을 모두 씁니다." },
  {
    value: "frontend",
    label: "프론트엔드 모드",
    icon: CodeXml,
    title: "프레젠테이션 모드의 모든 기능에 더해 요소 id·클래스·CSS, 개발 탭, 오토 레이아웃, 컴포넌트, 디자인 토큰, 반응형, 스크립트, 코드 보기·zip 내보내기를 씁니다.",
  },
];

/**
 * 프레젠테이션 모드 / 프론트엔드 모드 표시·전환.
 * - title: 제목 줄 오른쪽의 작은 표시. 모드는 새 프레젠테이션을 만들 때 고르므로
 *   여기서는 지금 모드만 보여 주고, 누르면 파일 → 옵션(기본 모드)을 연다.
 * - ribbon: 보기 탭의 전환 스위치.
 * 모드는 보이는 기능만 바꾸고 문서는 그대로다.
 */
export function ModeSwitch({ variant = "title" }: { variant?: "title" | "ribbon" }) {
  const mode = useEditor((s) => s.mode);
  const setMode = useEditor((s) => s.setMode);
  if (variant === "title") {
    const cur = OPTIONS.find((o) => o.value === mode) ?? OPTIONS[0];
    return (
      <button
        type="button"
        className="mode-badge"
        title={`${cur.title}\n누르면 파일 → 옵션에서 기본 모드를 바꿀 수 있습니다. (보기 탭에서도 바꿀 수 있습니다)`}
        onClick={() => openBackstage("file", "options")}
      >
        <cur.icon size={12} />
        <span>{cur.label}</span>
      </button>
    );
  }
  return (
    <div className={`mode-switch mode-switch-${variant}`} role="radiogroup" aria-label="화면 모드">
      {OPTIONS.map((o) => (
        <button
          key={o.value}
          type="button"
          role="radio"
          aria-checked={mode === o.value}
          className={`mode-opt${mode === o.value ? " is-active" : ""}`}
          title={o.title}
          onClick={() => setMode(o.value)}
        >
          <o.icon size={13} />
          <span>{o.label}</span>
        </button>
      ))}
    </div>
  );
}

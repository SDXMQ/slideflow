import { GraduationCap, Sparkles } from "lucide-react";
import { useEditor } from "../editor/store.ts";
import type { UiMode } from "../editor/mode.ts";

const OPTIONS: { value: UiMode; label: string; icon: typeof Sparkles; title: string }[] = [
  { value: "easy", label: "쉬운 모드", icon: Sparkles, title: "자주 쓰는 기능만 보입니다. 처음 쓰는 분께 알맞습니다." },
  {
    value: "advanced",
    label: "고급 모드",
    icon: GraduationCap,
    title: "모든 탭·작업 창과 세부 속성(그리기, 키프레임, 인터랙션, 3D 등)이 보입니다.",
  },
];

/**
 * 쉬운 모드 / 고급 모드 전환 스위치 (제목 줄 오른쪽).
 * 모드는 보이는 기능만 바꾸고 문서는 그대로다.
 */
export function ModeSwitch({ variant = "title" }: { variant?: "title" | "ribbon" }) {
  const mode = useEditor((s) => s.mode);
  const setMode = useEditor((s) => s.setMode);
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

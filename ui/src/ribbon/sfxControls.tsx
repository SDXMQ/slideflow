/** 디자인·전환·애니메이션 탭이 같이 쓰는 작은 리본 컨트롤 */

/** 리본용 체크박스 (화면 전환 시기 등) */
export function RibbonCheck({
  label,
  checked,
  onChange,
  disabled,
  title,
}: {
  label: string;
  checked: boolean;
  onChange: (v: boolean) => void;
  disabled?: boolean;
  title?: string;
}) {
  return (
    <label className={`sfx-check${disabled ? " is-disabled" : ""}`} title={title ?? label}>
      <input type="checkbox" checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span>{label}</span>
    </label>
  );
}

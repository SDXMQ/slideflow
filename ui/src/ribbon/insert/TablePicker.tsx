import { useState } from "react";

/** 표 크기 고르기 격자 (10×8). 마우스로 범위를 정하고 누르면 그 크기로 삽입 */
export function TablePicker({ onPick }: { onPick: (rows: number, cols: number) => void }) {
  const [hover, setHover] = useState<[number, number]>([0, 0]);
  const [hr, hc] = hover;
  return (
    <div className="tbl-picker" onMouseLeave={() => setHover([0, 0])}>
      <div className="tbl-picker-label">{hr && hc ? `${hc}×${hr} 표` : "표 삽입"}</div>
      <div className="tbl-picker-grid">
        {Array.from({ length: 8 }, (_, r) =>
          Array.from({ length: 10 }, (_, c) => (
            <button
              key={`${r},${c}`}
              type="button"
              aria-label={`${c + 1}×${r + 1} 표`}
              className={`tbl-picker-cell${r < hr && c < hc ? " is-on" : ""}`}
              onMouseEnter={() => setHover([r + 1, c + 1])}
              onClick={() => onPick(r + 1, c + 1)}
            />
          )),
        )}
      </div>
    </div>
  );
}

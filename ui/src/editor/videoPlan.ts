/**
 * 비디오 내보내기 시간표 (DOM 없이 계산만). 단위는 ms.
 *
 * 슬라이드 하나: 전환 → (자동 단계는 바로) → 클릭 단계는 앞 단계가 끝나고 `gap` 뒤 → 마지막 단계가 끝나고 `hold` 동안 머문다.
 * 프레임: 움직이는 구간은 fps 마다 한 장, 멈춘 구간은 한 장을 길게 (파일이 작고 그리기가 빠르다).
 */

export interface SlidePlan {
  /** 단계마다 시작 시각 (슬라이드 시작 기준) */
  stepsAt: number[];
  /** 움직이는 구간 [시작, 끝) */
  active: [number, number][];
  /** 슬라이드 길이 */
  end: number;
}

/**
 * @param stepLens 단계마다 길이 (끝없는 반복은 한 번 길이)
 * @param firstAuto 첫 단계가 슬라이드에 들어오면 바로 재생되는지
 * @param transition 들어오는 전환 길이
 * @param loops 슬라이드 끝까지 반복하는 효과가 있으면 그 효과가 시작하는 단계 번호 (없으면 null)
 */
export function planSlide(stepLens: number[], firstAuto: boolean, transition: number, hold: number, gap: number, loops: number | null = null): SlidePlan {
  const stepsAt: number[] = [];
  const active: [number, number][] = [];
  if (transition > 0) active.push([0, transition]);
  let t = transition;
  stepLens.forEach((len, i) => {
    const at = i === 0 && firstAuto ? t : t + gap;
    stepsAt.push(at);
    if (len > 0) active.push([at, at + len]);
    t = at + len;
  });
  const end = t + Math.max(0, hold);
  // 끝없이 반복하는 효과는 슬라이드가 끝날 때까지 움직인다
  if (loops !== null && stepsAt[loops] !== undefined) active.push([stepsAt[loops], end]);
  return { stepsAt, active, end };
}

export interface Frame {
  /** 시각 */
  t: number;
  /** 보이는 시간 */
  dur: number;
}

/**
 * 프레임 목록. 움직이는 구간과 그 직후 한 장은 fps 마다, 나머지는 앞 프레임을 늘린다.
 */
export function frameSchedule(end: number, fps: number, active: [number, number][]): Frame[] {
  const step = 1000 / fps;
  const n = Math.max(1, Math.ceil(end / step - 1e-9));
  const starts: number[] = [];
  let prevMoving = false;
  for (let i = 0; i < n; i++) {
    const t = i * step;
    const moving = active.some(([a, b]) => t + step > a && t < b);
    if (i === 0 || moving || prevMoving) starts.push(t);
    prevMoving = moving;
  }
  return starts.map((t, i) => ({ t, dur: (starts[i + 1] ?? end) - t }));
}

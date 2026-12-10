import { Stage } from "./stage/Stage.tsx";

/**
 * M0 셸: 빈 1920x1080 스테이지만 창 크기에 맞춰 표시한다.
 * 썸네일/툴바/속성 패널은 M1a 이후에 이 레이아웃에 추가된다.
 */
export function App() {
  return (
    <div className="app">
      <main className="workspace">
        <Stage />
      </main>
    </div>
  );
}

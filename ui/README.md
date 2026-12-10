# SlideFlow UI

React 19 + Vite 8 + TypeScript 프런트엔드. Tauri 셸(`../src-tauri`)의 WebView2 안에서 실행된다.

## 준비 (Windows)

- Node.js 20 이상, Rust stable(MSVC), [Tauri 2 사전 요구사항](https://v2.tauri.app/start/prerequisites/) (WebView2는 Windows 10/11에 기본 포함)

## 실행

```powershell
cd ui
npm install
npm run tauri dev     # 데스크톱 앱 (Vite 개발 서버 1420 포트 자동 실행)
npm run dev           # 브라우저에서 UI만 확인: http://localhost:1420
npm run build         # 타입 검사 + ui/dist 빌드
npm run tauri build   # MSI/NSIS 설치 파일
```

`npm run tauri`는 저장소 루트로 이동해 Tauri CLI를 실행하므로 `src-tauri/`를 자동으로 찾는다.

## 구조

- `src/stage/` — 1920x1080 고정 좌표계 스테이지. `fit.ts`가 배율을 계산하고 `Stage.tsx`가 적용한다.
  적용 방식은 현재 `transform: scale()`이며, DESIGN.md §7 검증 결과에 따라 `Stage.tsx`만 바꾸면 된다.
  배율은 `--stage-scale` CSS 변수로도 노출된다.

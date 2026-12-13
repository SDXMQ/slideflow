# 편집기 UI 확장 API (ui/)

리본 탭·작업 창·캔버스 레이어를 **파일 하나 추가/수정**으로 끼워 넣는 방법. 공용 목록 파일은 없다 (`import.meta.glob` 자동 등록).

## 레이아웃

```
제목 줄 (빠른 실행: 저장 / 실행 취소 / 다시 실행 / 처음부터 쇼, 프레젠테이션/프론트엔드 모드)  shell/TitleBar.tsx
탭 바 + 리본                                                     shell/Ribbon.tsx
썸네일 | 캔버스 + 노트 | 작업 창                                    shell/SlidePanel.tsx, canvas/Canvas.tsx, shell/NotesPane.tsx, shell/Views.tsx
상태 표시줄 (슬라이드 n/m, 노트, 보기, 확대/축소, 맞춤)              shell/StatusBar.tsx
슬라이드 쇼 오버레이                                                slideshow/SlideShow.tsx
```

## 1. 리본 탭 — `ui/src/ribbon/tabs/<id>.tsx`

```tsx
import { Sparkles } from "lucide-react";
import { RibbonButton, RibbonGroup } from "../components.tsx";
import type { RibbonTabDef } from "../registry.ts";

function MyTab() {
  return (
    <RibbonGroup label="그룹 이름">
      <RibbonButton size="large" icon={Sparkles} label="버튼" onClick={() => {}} />
    </RibbonGroup>
  );
}
const tab: RibbonTabDef = { id: "insert", label: "삽입", order: 20, Component: MyTab };
export default tab;
```

등록된 탭과 순서: 파일 0(백스테이지) · 홈 10 · 삽입 20 · 그리기 30 · 디자인 40 · 전환 50 · 애니메이션 60 · 슬라이드 쇼 70 · 보기 80. 스텁 파일이 이미 있으니 **자기 탭 파일만** 고친다.

공용 컴포넌트 (`ribbon/components.tsx`):

| 컴포넌트 | 용도 |
|---|---|
| `RibbonGroup label frontend?` | 아래 이름표가 붙은 그룹. `frontend` 면 프론트엔드 모드에서만 보임 (§8) |
| `RibbonStack` / `RibbonRow` | 작은 컨트롤 세로 3줄 / 가로 한 줄 |
| `RibbonButton icon label size(large/small/icon) active disabled onClick` | 버튼. 아이콘은 **lucide-react만** 사용 |
| `RibbonDropdown split? onClick children(close)` | 드롭다운 / 분할 버튼. 내용은 `MenuItem`, `MenuSeparator`, `MenuHeader` |
| `RibbonSelect value options onChange editable?` | 콤보박스 (글꼴, 크기) |
| `RibbonNumber value onCommit min max step suffix` | 숫자 입력 (Enter/blur 시 커밋) |
| `RibbonGallery items render selected onPick` | 갤러리 (테마, 전환, 애니메이션, 도형) |
| `ColorDropdown icon label color onPick themeColors allowNone` | 색 선택 |
| `Popover` | 임의 팝오버 |

미구현(보류) 기능 버튼은 `disabled` + `title="곧 지원 예정"` 으로 둔다.

## 2. 에디터 상태 — `ui/src/editor/store.ts`

zustand 스토어. React 안에서는 `useEditor(s => s.x)`, 밖에서는 `editor().x`.

- `doc: Presentation | null` — 코어 문서의 **읽기 전용 사본**. 직접 수정 금지.
- `apply(cmd): Promise<boolean>` — 코어 커맨드 1회 커밋 = Undo 1단계, 끝나면 자동 `refresh()`.
- `undo()`, `redo()`, `refresh()`, `status {canUndo, canRedo, dirty}`
- `currentSlideId`, `selectSlide(id)`
- `selection: Id[]`, `setSelection(ids)` — 현재 슬라이드의 선택 요소
- `editingTextId` — 텍스트 편집 중인 요소
- `tool: string`, `setTool(t)` — 캔버스 도구. `"select"`가 기본, 그 외(`"pen"` 등)는 레이어가 해석. select가 아니면 선택 오버레이는 포인터를 받지 않는다.
- `rightPane`, `toggleRightPane(id)` — 오른쪽 작업 창
- `view: "normal"|"sorter"|"reading"`, `zoom: number|"fit"`, `effectiveScale`
- `showNotes/showRuler/showGrid/showGuides`, `toggle(key)`
- `show: {startIndex}|null`, `startShow("start"|"current")`, `endShow()`
- `slideHtml[slideId]` — 코어 `render_slide` 결과 (캔버스·썸네일 공용), `runtimeCss`
- 헬퍼: `currentSlide()`, `selectedElements()`, `useCurrentSlide()`, `useSelectedElements()`

자주 쓰는 동작 (`editor/actions.ts`): `addSlide(slide?)`, `duplicateSlide`, `deleteSlides`, `moveSlide`, `insertElement(el)` (삽입 후 선택), `newElement(content, frame?)`, `textContent(text, run?, para?)`, `deleteSelection`, `copySelection/cutSelection/paste`, `duplicateSelection`, `nudgeSelection`, `applyToSelection(el => Command|null)`, `updateSelectedText(fn)`, `updateSelectedRuns(fn)`, `batch(cmds)`.

## 3. 문서 모델 TS 타입 — `ui/src/model.ts`

`crates/slideflow-core/src/model.rs`의 미러. 코어에 필드/변형을 추가하면 **같은 커밋에서** 여기도 맞춘다. `Command` 타입은 열려 있어(`{type: string} & Record`) 새 코어 커맨드도 바로 보낼 수 있다.

## 4. 작업 창 — `ui/src/panes/<id>.tsx`

```tsx
import type { PaneDef } from "./registry.ts";
const pane: PaneDef = { id: "animation", title: "애니메이션 창", width: 300, Component: () => <div>…</div> };
export default pane;
```
열기/닫기: `editor().toggleRightPane("animation")`. 프론트엔드 모드 전용 창이면 `level: "frontend"` (§8).

## 5. 캔버스 레이어 — `ui/src/canvas/layers/<id>.tsx`

스테이지와 같은 좌표계(1920×1080, 스케일 적용된 컨테이너 안)에 그려진다.

```tsx
import type { CanvasLayerDef } from "../registry.ts";
const layer: CanvasLayerDef = {
  id: "ink", order: 200,
  Component: ({ scale, toStage }) => /* tool === "pen" 일 때만 pointer-events 켜기 */ null,
};
export default layer;
```
`toStage(clientX, clientY)` → 스테이지 좌표. 드래그 규칙은 DESIGN §3 (이동 중엔 DOM만, 끝날 때 커맨드 1회).

## 6. 캔버스 동작 (셸이 제공)

- 클릭 선택, Shift/Ctrl 추가 선택, 빈 곳 드래그 = 영역 선택
- 이동(Shift: 축 고정, 스마트 가이드 스냅·Alt로 해제), 8방향 리사이즈(Shift: 비율, Ctrl: 중심 기준, 회전된 요소는 로컬 좌표계), 회전 핸들(Shift: 15°)
- 더블클릭/Enter: 텍스트 편집 (Tiptap 서식 있는 텍스트 에디터, Esc/바깥 클릭으로 커밋)
- 단축키: Ctrl+Z/Y, Ctrl+C/X/V/D/A, Delete, 방향키(Shift 10px), Ctrl+M 새 슬라이드, F5 / Shift+F5 쇼, Ctrl+S 저장

## 7. 병렬 작업 규칙

- 자기 탭/창/레이어 파일은 자유롭게. 공용 파일(`model/`, `command.rs`, `export/html/`, `runtime/*`, `ui/src/model.ts`, `ui/src/styles/`)은 **작게, 끝에 추가**하거나 모듈 단위로 나눈 위치에 맞춘다 (열거형 변형은 마지막에, CSS는 기능별 파일 끝 섹션에 추가).
- 커밋은 한국어, 단계별로, 그 단계 파일만 명시적 경로로 스테이징. push 금지.

## 8. 프레젠테이션 모드 / 프론트엔드 모드 — `ui/src/editor/mode.ts`

화면에는 두 모드가 있다. 모드는 **보이는 것만** 바꾸고 문서·저장 형식은 그대로다 (모드를 바꿔도 문서가 달라지지 않는다).

- **프레젠테이션 모드** (`"presentation"`, 처음 실행 기본값): PowerPoint 에 있는 기능은 **모두** 여기에 둔다.
- **프론트엔드 모드** (`"frontend"`): 프레젠테이션 모드의 모든 기능 + 웹 개발에 필요한 코드 단위 기능. 즉 프레젠테이션 모드의 상위 집합.

상태: `editor().mode`, `editor().setMode("presentation" | "frontend")` (localStorage `slideflow.uiMode` 에 기억).
예전 이름(`"easy"` 쉬운 모드 / `"advanced"` 고급 모드)으로 저장된 값은 `loadMode()` 가 읽을 때 새 이름으로 바꿔 다시 저장한다 (`normalizeMode` in `editor/modePrefs.ts`).
`.sflow` 문서에는 모드가 저장되지 않는다.
모드는 새 프레젠테이션을 만들 때 고르고(`shell/ModePickDialog.tsx`), 제목 줄 오른쪽 표시·보기 탭 "화면 모드"·파일 → 옵션에서도 바꾼다.

**나누는 기준**: PowerPoint 에 같은 기능이 있으면 프레젠테이션 모드(두 모드 모두)에 둔다. 웹 개발에만 쓰는 코드 단위 기능만 프론트엔드 전용으로 표시한다.

| 단위 | 방법 |
|---|---|
| 리본 탭 | `RibbonTabDef.level: "frontend"` (예: 개발 탭) |
| 리본 그룹 | `<RibbonGroup label="…" frontend>` |
| 버튼·메뉴·그룹 컴포넌트 하나 | `<FrontendOnly>…</FrontendOnly>` 로 감싼다 |
| 작업 창 | `PaneDef.level: "frontend"` — 보기 탭 목록에서 빠지고, 프레젠테이션 모드로 바꾸면 닫힌다 |
| 컴포넌트 안 분기 | `const frontend = useIsFrontend()` |

프레젠테이션 모드에서 숨긴 설정이 개체에 들어 있으면(배경 흐림, 웹 효과, 인터랙션, 요소 속성, 화면비 위치 기준) 서식 창이 "프론트엔드 모드 설정이 적용되어 있어요" 안내와 "프론트엔드 모드로 보기" 버튼을 띄운다 (`frontendSettingsOf` in `panes/format.tsx`). 슬라이드 이동·링크 동작(삽입 탭 "동작")은 PowerPoint 의 실행 설정이라 안내하지 않는다.

현재 나눈 기준 (프론트엔드 모드 전용인 것):

| 위치 | 프론트엔드 모드 전용 |
|---|---|
| 리본 탭 | 개발 |
| 홈 | 글꼴 관리 버튼 (글꼴 창) |
| 애니메이션 | 인터랙션 그룹, 상시 모션, 텍스트 효과(글자 쪼개기·타자기 등), 키프레임 편집·모션 프리셋 |
| 서식 창 | 뒤 배경 흐림, 화면비가 다를 때 위치, CSS 복사 |
| 작업 창 | 요소 속성(id·클래스·CSS·상태 CSS), 스타일시트, 코드 보기, 오토 레이아웃, 컴포넌트, 디자인 토큰, 반응형, 스크립트, 인터랙션, 키프레임 편집, 글꼴 |
| 캔버스 | 반응형 미리보기(태블릿·모바일 중단점) |

두 모드 모두에 있는 것 (PowerPoint 기능): 그리기 탭, 레이어 창(PowerPoint 선택 창), 메모 창, 위/아래 첨자, 굵기·자간, 텍스트 세로 맞춤, 3D 모델, 다이어그램, 머리글/바닥글, 날짜·슬라이드 번호, 수식, 미디어 자동·반복 재생, 고급 애니메이션(애니메이션 추가·애니메이션 창), 애니메이션 타이밍, 이동 경로, 전환 타이밍, 모핑·3D 전환, 쇼 설정, 모니터, 눈금자·눈금선, 표 스타일 옵션, 디자인 탭 3D(3D 배경 장면·기울이기·입체 텍스트 = PowerPoint 3D 서식·3D 회전), 서식 창의 그라데이션·그림자·네온·반사·부드러운 가장자리.


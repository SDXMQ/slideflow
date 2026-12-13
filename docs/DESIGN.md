# SlideFlow 설계 문서 (v1.0)

> 작성일: 2026-12-10 · 최종 갱신: 2026-12-13 · 상태: `v1.0.0` 구현 반영
> v1.0 변경: 스키마 v2(`minReaderVersion`)·마이그레이션, `sf-asset://` 프로토콜·증분 렌더링·비동기 I/O, Rust 측 파일 경로 보안 경계, 대형 모듈 분리, `slideflow-mcp`·폴더형 `.zip`/PDF/이미지 내보내기·`.pptx` 가져오기·CI/테스트 반영.
> v0.3 변경: 이름 SlideFlow, 확장자 `.sflow`, 프런트엔드 React 확정, 저장소 구조(§2.1) 추가.
> v0.2 변경: 외부 리뷰 반영 — 드래그 임시 상태 분리, HTML 왕복 편집, 폰트/이미지 내보내기 정책, scale×backdrop-filter 사전 검증, Tiptap 모드 분리, MIT 런타임, M1 분할, 확장자 정책. (§14 변경 이력 참고)

## 1. 한 줄 요약

PowerPoint처럼 **드래그 앤 드롭으로 슬라이드를 편집**하고, 결과물을 **단일 HTML 파일(프레젠테이션)** 로 내보내는 Windows 데스크톱 앱. 코어는 Rust.
HTML/CSS만 가능한 표현(그라디언트, 글래스모피즘, blur, 트랜지션 애니메이션 등)을 버튼 몇 번으로 쓸 수 있게 하는 것이 차별점.

### "클린룸" 원칙
- PowerPoint의 **UX 개념**(썸네일/캔버스/속성 패널, 애니메이션 창 등)만 참고하고 독립 구현한다.
- Microsoft의 코드, 아이콘, 템플릿, 폰트, 이름/브랜딩, `.pptx` 내부 구현을 복사하지 않는다. (`.pptx` 가져오기는 공개 표준 ECMA-376 기반으로만 독립 구현)
- 앱 이름, 저장소 이름, 파일 확장자에 **`ppt` 문자열을 쓰지 않는다**. 앱 이름은 **SlideFlow**, 프로젝트 파일 확장자는 **`.sflow`** 로 확정 (폴더 이름 "webppt"는 기존 가칭).

### 라이선스
- 앱 본체(에디터, 코어): **GPL-3.0** (현 저장소 LICENSE).
- 내보낸 HTML에 삽입되는 **`runtime/` (JS/CSS)는 MIT**로 분리. 별도 `runtime/LICENSE` 파일과 소스 헤더로 명시하고, README에 "사용자가 만든 출력물에는 GPL이 적용되지 않는다"는 출력물 조항을 둔다.

## 2. 핵심 결정: 기술 스택

결과물이 HTML이므로, **편집 캔버스가 실제 브라우저 엔진으로 렌더링되어야** WYSIWYG가 보장된다.

| 옵션 | 캔버스 렌더링 | 장점 | 단점 |
|---|---|---|---|
| **Tauri 2 (WebView2) + Rust 코어** ✅ 채택 | 실제 Chromium(Edge WebView2) | 편집 화면 = 내보낸 HTML. CSS 효과/애니메이션 그대로 미리보기. 설치 용량 작음 | UI 일부는 TS/웹 기술 |
| egui / iced / Slint | 자체 렌더러 | 100% Rust | CSS 효과 재현 불가 → 편집 화면과 결과 불일치 |
| Dioxus Desktop | WebView2 | UI도 Rust | 드래그/리치텍스트 생태계 부족 |
| Electron | Chromium 번들 | 생태계 최대 | Rust 아님, 용량 큼 |

**구조**
- **`slideflow-core` crate**: 문서 모델(`model/`), 커맨드/Undo·Redo, 저장/로드, HTML/`.zip`/PDF/이미지 내보내기(`export/`), HTML·PPTX 가져오기(`import/`), 에셋·폰트 파이프라인, 검증. UI 독립 → CLI·MCP·단위 테스트 공유.
- **`slideflow-cli` / `slideflow-mcp` crates**: 커맨드라인 변환/검사 도구 및 AI 에이전트용 MCP 서버.
- **`slideflow-app` (Tauri 셸)**: 창, 메뉴, Rust 측 파일 대화상자/허용 목록 보안 경계, `sf-asset://` 커스텀 프로토콜, 비동기 I/O IPC.
- **`ui` (TypeScript + React)**: 툴바/패널, 스타일 모듈(`styles/`), 캔버스 조작(선택·이동·리사이즈·회전·스냅), 증분 슬라이드 렌더 캐시(`editor/renderCache.ts`), 텍스트 편집(Tiptap React 바인딩).
- **`runtime` (바닐라 JS, MIT)**: 발표 네비게이션·애니메이션 시퀀서·효과 모듈(`effects/`). 내보낸 HTML과 에디터 미리보기가 **동일 코드** 사용.


### 2.1 저장소 구조 (`v1.0.0` 기준)

```text
/                      Cargo workspace 루트 (Cargo.toml, .gitignore, README)
├─ crates/
│  ├─ slideflow-core/  문서 모델(model/), 커맨드/Undo, .sflow 저장·로드,
│  │                   내보내기(export/{html/,shapes/,site.rs,pdf.rs,images.rs,...}),
│  │                   가져오기(import/{html.rs,pptx/})
│  ├─ slideflow-cli/   `slideflow` CLI
│  └─ slideflow-mcp/   MCP 서버 (`slideflow-mcp`)
├─ src-tauri/          Tauri 2 셸 (crate `slideflow-app`, lib `slideflow_app_lib`)
├─ ui/                 React + Vite 프런트엔드 (`src/styles/` CSS 모듈 및 테스트 포함)
├─ runtime/            MIT 런타임: slideflow-runtime.js, slideflow-runtime.css, effects/, LICENSE
├─ scripts/            런타임 헤드리스 브라우저 테스트 (`test-runtime.mjs`) 등 보조 스크립트
├─ web/                문서/데모용 정적 웹 리소스
├─ samples/            샘플 문서 (*.json, *.sflow)
└─ docs/               설계·로드맵·UI API·MCP 문서
```

- `slideflow-core`는 `runtime/slideflow-runtime.js`·`.css`를 빌드 시 `include_str!`로 내장한다 (파일이 아직 없으면 build.rs가 최소 스텁 사용).
- Rust 크레이트 이름은 `slideflow-*`, Tauri 앱 크레이트는 `slideflow-app`.
- 빌드 산출물(`target/`, `node_modules/`, `dist/`)은 커밋하지 않는다.

### 2.2 내보낸 HTML DOM 계약 (core ↔ runtime)

core가 생성하고 runtime이 읽는 마크업. 양쪽은 이 계약만 지키면 독립적으로 작업할 수 있다.

```html
<div class="sf-deck" data-width="1920" data-height="1080">
  <section class="sf-slide" data-slide-id="s1" data-transition="fade" data-transition-duration="500">
    <div class="sf-el sf-text" data-el-id="e1"
         style="left:120px;top:80px;width:800px;height:200px;transform:rotate(0deg);..."
         data-anim="fade-in" data-anim-trigger="on-click|with-previous|after-previous"
         data-anim-delay="0" data-anim-duration="600" data-anim-easing="ease-out">...</div>
  </section>
  <aside class="sf-notes" hidden>...</aside>  <!-- 슬라이드 내부, 발표자 노트 -->
</div>
<script id="slideflow-source" type="application/json">{ ...document.json... }</script>
```

- 스테이지 크기 = `data-width` × `data-height`. `.sf-el`은 `position:absolute` 기준.
- 애니메이션 프리셋 이름: `fade-in`, `slide-in-left|right|up|down`, `zoom-in`, `blur-in`, `typewriter`. 전환: `none`, `fade`, `slide`, `zoom`.
- 효과 프리셋은 클래스로 표시: `sf-fx-glass`, `sf-fx-neon`, `sf-fx-gradient-text` (CSS는 runtime이 제공, 파라미터는 CSS 변수 `--sf-*`).
- 계약 확장(v0.0.2, 모두 선택): `.sf-deck[data-loop]`, `.sf-slide[data-hidden|data-transition-direction|data-transition-sound|data-advance-click|data-advance-after]`, `.sf-el[data-anims]`(요소당 여러 애니메이션 JSON 목록). 전환 추가: `wipe`, `cover`, `reveal`, `flip`, `blur`. 상세: runtime/README.md
- 계약 확장(v0.0.3, 선택): `.sf-deck[data-fit="fill"]` 화면 채우기, `.sf-el[data-ax|data-ay]` 위치 기준 (모델: `ShowSettings::fit`, `Element::anchor`)

## 3. 상태 경계: Rust 원본 vs 프런트 임시 상태

**원칙**: 영속 상태의 단일 원본은 Rust `core`. 단, 고빈도 인터랙션의 **임시(transient) 상태는 프런트에서만** 처리한다.

| 단계 | 처리 위치 | 내용 |
|---|---|---|
| `pointerdown` | UI | 대상 요소·시작 frame 스냅샷, 스냅 후보(다른 요소 가장자리/중앙) 미리 계산 |
| `pointermove` (60~120Hz) | UI만 | `requestAnimationFrame`으로 묶어 DOM `transform`만 갱신, 스마트 가이드 스냅 계산·표시. **IPC 없음** |
| `pointerup` | UI → Rust 1회 | 최종 변화량으로 `MoveElements` / `ResizeElement` / `RotateElement` 커맨드 1회 커밋 → Undo 1단계 |
| 커밋 응답 | Rust → UI | 정규화된 결과(스냅/클램프 적용 후) 반환, UI 확정 반영. 실패 시 시작 스냅샷으로 롤백 |

- 같은 규칙을 슬라이더류 속성 조절(투명도, blur 반경 등)에도 적용: 드래그 중엔 CSS 변수로 미리보기, 놓을 때 커밋.
- 회전된 요소 리사이즈는 로컬 좌표계로 역변환해 계산하는 공용 유틸을 UI에 둔다 (M1a 핵심 난제).

### 3.1 IPC 성능·동시성 및 보안 경계 (`v1.0.0`)

- **에셋 커스텀 프로토콜 (`sf-asset`)**: 편집기 스테이지 렌더 시 이미지·영상·오디오를 IPC base64로 매번 직렬화하지 않고 `sf-asset://<asset_id>` URI로 전달한다. Rust 측 프로토콜 핸들러가 HTTP `Range`(206 Partial Content)를 지원하며, SVG 래스터화 등 self-contained 출력이 필요할 때만 `inline_assets = true`(`DataUriResolver`)로 전환한다.
- **증분 슬라이드 렌더링 & 순서 보장**: 편집 커맨드 실행 시 변경된 슬라이드만 선별 렌더링(`render_slide` + `ui/src/editor/renderCache.ts`)하며, `AppState::doc_gen` 세대 번호와 `Editor::revision()`을 통해 오래된 응답 덮어쓰기와 저장 지점(`mark_saved_revision`)을 정확히 추적한다.
- **비동기 파일/내보내기 I/O**: 열기·저장·복구·HTML/ZIP/PDF 내보내기 IPC 명령은 `async fn` + `tokio::task::spawn_blocking`으로 실행하며, 필요한 상태(문서 복제본 등)만 추출한 뒤 Mutex 잠금을 즉시 해제해 UI 스레드 및 편집 명령 지연을 방지한다.
- **Rust 측 파일 경로 보안 경계**: WebView가 임의 파일 시스템 경로를 전달해 읽기/쓰기하지 못하도록 파일 열기·다른 이름으로 저장·내보내기(`open_document_dialog`, `save_document_as`, `export_html_dialog`, `export_site_dialog`, `pick_export_pdf`, `pick_export_images`)는 모두 Rust 측 네이티브 대화상자에서 경로를 선택한다. 최근 문서 열기(`open_recent_document`)와 래스터 내보내기 커밋(`write_export_*`) 역시 `recent::is_known` 및 `FileState::pending_export` 허용 목록으로 검증한다.

## 4. 문서 모델

```text
Presentation
├─ meta: { title, schema_version (v2), min_reader_version?, size: 1920x1080, theme_id, show_settings }
├─ theme: { colors[], fonts{heading, body}, background }
├─ tokens: { colors, spacing, radius, shadows, ... }   // 디자인 토큰
├─ stylesheet?: string                                // 문서 공용 CSS
├─ assets: [ { id, kind: image|font|video|audio|model3d, path, hash, width, height } ]
└─ slides: [ Slide ]
     Slide
     ├─ id, background (color | gradient | image | mesh)
     ├─ transition: { kind: fade|slide|zoom|..., duration, easing }
     ├─ notes
     └─ elements: [ Element ]   // z-order = 배열 순서
          Element
          ├─ id, name, kind, hidden?, locked?, frame: { x, y, w, h, rotation }, web?: { html_id, classes, css }
          ├─ style: { fill, border, radius, shadow, opacity, blur, backdrop_blur, blend_mode, ... }
          ├─ effects: [ PresetEffect ]
          ├─ content: Text(리치텍스트 런) | Shape | Image | Video | Audio | Model3D | Chart | Table | Diagram | Zoom ...
          └─ animations: [ Animation ]
```

- **스키마 버전 및 호환성(`v2`)**: `SCHEMA_VERSION = 2`. v1 문서는 로드 시 `migrate` / `migrate_step`으로 v2로 자동 마이그레이션하며, 상위 기능을 사용한 문서가 `min_reader_version`을 명시하면 구버전 리더에서 명시적으로 호환 오류를 안내한다(`Presentation::required_reader_version()`).
- 위치는 스테이지 절대좌표 + 앵커/반응형 브레이크포인트/오토 레이아웃(`layout.rs`, `responsive.rs`) 조합.
- 모든 편집은 `Command`로 표현 → Undo/Redo, 자동저장, 저장 revision 추적, 향후 협업 기반.

## 5. 파일 포맷, 가져오기 및 HTML 왕복 편집

프로젝트(`.sflow`), 단일 HTML(`.html`), 폴더형 웹사이트(`.zip`), PDF/래스터 이미지(`.pdf`, `.png`/`.webp`), 그리고 `.pptx` 가져오기를 지원한다.

| | 프로젝트 파일 (ZIP, `.sflow`) | 단일 HTML (`.html`) | 폴더형 웹사이트 (`.zip`) |
|---|---|---|---|
| 용도 | **무손실 작업 원본** | 공유·발표, 빠른 수정 | 정적 호스팅 배포·코드 편집 |
| 내용 | `document.json` + `assets/` 원본 그대로 | 렌더된 슬라이드 + 런타임 + **내장 소스 JSON** + 최적화된 에셋 | `index.html` + `css/` + `js/` + `assets/` (+ 선택적 `slideflow.json`) |
| 이미지 | 원본 해상도·포맷 보존 | 리사이즈 + WebP 재압축본 (§6) | 최적화된 별도 에셋 파일 |
| 앱에서 다시 열기 | 완전 복원 (`v1→v2` 마이그레이션 지원) | 구조·텍스트·스타일·애니메이션 복원, **이미지는 압축본으로만 복원** | (선택적 `slideflow.json` 포함 시) |

**왕복 편집 및 호환성 보장**
- 내보낸 HTML에 `<script id="slideflow-source" type="application/json">`로 `document.json`을 심는다. 에셋은 HTML 본문에 인라인된 data URI를 재사용한다.
- 내보낸 `.html` 및 `.pptx` 가져오기를 지원한다(임의 일반 HTML 가져오기는 미지원).
- HTML에서 복원한 문서는 상단에 "원본 이미지 해상도가 아닐 수 있음 — 프로젝트 파일로 저장 권장" 배너 표시.
- 내장 JSON의 `schema_version`(`v2`)과 `min_reader_version`을 확인해 구버전 문서 자동 마이그레이션 및 미지원 상위 스키마 방어를 수행한다.

## 6. 내보내기 에셋 정책

### 폰트 (MVP 기본값: CDN + 시스템 폴백)
- 기본: 웹폰트 CDN `<link>` (예: Google Fonts / jsDelivr의 Pretendard 등 — CDN 쪽에서 `unicode-range` 분할을 이미 해 주므로 한글도 필요한 조각만 로드됨) + `font-family` 시스템 폴백 체인.
- 폰트 피커는 MVP에서 **CDN 제공 폰트 + 표준 시스템 폰트 목록**으로 제한해 "발표 PC에 폰트 없음" 문제를 줄인다.
- 텍스트 박스 넘침 완화: 내보낸 런타임이 로드 후 텍스트 박스 overflow를 감지해 콘솔 경고(디버그 모드) — 측정용.
- **구현됨**: 가져온 TTF/OTF 와 PC 설치 글꼴은 문서에 쓰인 글자만 서브셋해 WOFF2 로 인라인한다 (`fontcull` + `ttf2woff2`, 순수 Rust). OS/2 `fsType` 이 임베딩을 막는 글꼴은 넣지 않고 글꼴 창에서 경고한다. 원래 계획: 왕복 편집 시엔 서브셋이 아니라 소스 JSON의 폰트 이름으로 원본 폰트를 다시 찾으므로 글리프 누락 문제를 피할 수 있다. 순수 Rust 후보(예: `subsetter`, `allsorts` + `brotli`)를 먼저 검토하고 HarfBuzz 바인딩은 차선.

### 이미지
- 프로젝트 파일: 원본 보존.
- 단일 HTML 내보내기: `core`에서 표시 크기 기준 **최대 2배(스테이지 기준)로 리사이즈 → WebP 재압축 → Base64 인라인**. 투명도 유지, 품질 기본값 85 (옵션 노출).
- 폴더형 내보내기(`.zip`: `index.html` + `css/` + `js/` + `assets/`)는 같은 이미지 파이프라인을 쓰되 Base64 대신 실제 파일로 저장한다.
- PDF(`.pdf`) 및 슬라이드별 PNG/WebP 이미지 내보내기는 Rust 측 pending 경로 검증과 함께 별도 내보내기 모듈(`export/pdf.rs`, `export/images.rs`)로 지원한다.
- 사용 crate: `image` + `webp` 등 순수 Rust/MSVC 호환 파이프라인 사용.

## 7. M0 렌더링 사전 검증: 스케일링 × backdrop-filter

`transform: scale()` 부모 아래 `backdrop-filter: blur()`, 소수점 픽셀 경계에서 블러 깨짐/텍스트 흐림이 생길 수 있다. M0에서 **단일 테스트 HTML**로 먼저 확인:

- 대상: 1920x1080 스테이지 위 글래스 카드 + 작은 본문 텍스트 + 1px 테두리
- 비교 방식: (a) `transform: scale()` (b) CSS `zoom` (c) 스테이지를 CSS 변수 단위로 그리는 방식(`calc(var(--u) * N)`)
- 환경: WebView2(앱 내), Edge, Chrome / 배율 100%·125%·150% / 창 크기 여러 개
- 결과로 에디터·런타임 공통 스케일 방식을 확정하고 테스트 페이지는 회귀 테스트로 저장소에 남긴다.

## 8. 애니메이션 시스템

- **프리셋**: 등장(페이드, 슬라이드 인, 줌, 블러 인, 타이핑), 강조(펄스, 흔들림, 글로우), 퇴장. 프리셋 = keyframes + 기본 duration/easing.
- **트리거**: 클릭 시 / 이전과 함께 / 이전 후.
- **타임라인 패널**: 드래그로 순서 변경, 지연/길이 조절.
- **애니메이션 순서 모델**: 요소마다 `animations[]`, 슬라이드 안 순서는 각 애니메이션의 `order` 키 (정렬: order → 요소 z 순서 → 요소 안 인덱스). 애니메이션 창에서 순서를 바꾸면 슬라이드 전체를 0..n 으로 다시 매겨 `SetAnimations` Batch 1회로 커밋 (ui/src/animation/sequence.ts, core `anim_sequence`).
- **전환**: fade, slide, zoom (MVP) / Morph류(FLIP 보간)는 후순위.
- CSS keyframes + Web Animations API, 외부 라이브러리 없음. `prefers-reduced-motion` 존중.

## 9. HTML 전용 효과 프리셋

글래스모피즘, 그라디언트/메시 배경, 그라디언트 텍스트, 소프트 섀도/네온 글로우, 노이즈 텍스처, 블렌드 모드, CSS 마스크, 애니메이티드 그라디언트. 임베드(YouTube, 코드 블록, iframe)는 후순위 일부.

## 10. 에디터 UX와 텍스트 편집

```
┌──────────────── 상단 툴바(홈/삽입/디자인/애니메이션/보기) ────────────────┐
│ 썸네일 │              캔버스 (16:9 스테이지)              │ 속성 패널 │
├────────┴──────────────────── 발표자 노트 ──────────────────┴───────────┤
```

### 텍스트 편집: Tiptap(ProseMirror) + 모드 분리
- 순수 `contenteditable`은 붙여넣기 HTML 오염, 개행 불일치, Undo 충돌 때문에 쓰지 않는다.
- **캔버스 모드**(기본): 텍스트 박스는 일반 요소처럼 선택/이동. Ctrl+Z → Rust Undo.
- **텍스트 편집 모드**(더블클릭/Enter 진입): 해당 박스에만 Tiptap 인스턴스를 붙임. 이 동안 Ctrl+Z는 **Tiptap 내부 히스토리**만 사용.
- 편집 종료(Esc/바깥 클릭/blur) 시 Tiptap JSON → 스키마화된 런 배열로 변환해 `SetTextContent` 커맨드 1회 커밋 → Rust Undo 1단계. 변경이 없으면 커밋 안 함.
- 붙여넣기는 스키마에 허용된 마크(굵게, 기울임, 밑줄, 색, 크기, 링크, 목록)만 남기고 정리.
- 단축키: Ctrl+C/V/D/Z/Y, 방향키 이동, Shift 비율 고정, Alt 스냅 해제, F5 미리보기.

## 11. 결정 사항

| 항목 | 결정 | 메모 |
|---|---|---|
| 앱 이름 / 확장자 | **SlideFlow / `.sflow`** | 2026-12-10 확정 |
| 프런트엔드 | **React** | Tiptap 공식 React 바인딩 활용. 캔버스 드래그는 §3대로 DOM 직접 조작 |
| 텍스트 편집 | Tiptap + 모드 분리 | v0.2 확정 |
| 런타임 라이선스 | MIT | v0.2 확정 |
| 폰트 (MVP) | CDN + 시스템 폴백 | 서브세팅은 v0.2 |

## 12. MVP 범위

**포함 (v0.1)**
1. Cargo workspace (`core`, `app`) + `ui` + `runtime`
2. 슬라이드 추가/삭제/복제/순서 변경
3. 요소: 텍스트, 사각형/원, 이미지 — 이동·리사이즈·회전·z-order, 스마트 가이드
4. 스타일: 채우기(단색/그라디언트), 테두리, 모서리, 그림자, 글래스
5. 등장 애니메이션 프리셋 5종 + 트리거 3종, 전환 3종
6. Undo/Redo, 프로젝트 파일 저장/열기
7. 단일 HTML 내보내기(소스 JSON 내장, 이미지 WebP 최적화, 폰트 CDN) + `.html` 드래그로 다시 열기
8. 발표 모드(F5)

**제외 (후순위)**: 폰트 서브세팅/WOFF2 인라인(v0.2), Morph 전환, 표/차트, `.pptx` 가져오기, 일반 HTML 가져오기, PDF 내보내기, 협업, macOS/Linux 빌드

## 13. 마일스톤

| 단계 | 내용 | 완료 기준 |
|---|---|---|
| **M0** | 스캐폴딩: workspace, Tauri 셸, `core` 모델+직렬화 테스트, CLI 최소 HTML 내보내기, **§7 스케일링 검증 페이지**, WebP 인코더 MSVC 빌드 확인 | CLI로 샘플 JSON → HTML 생성, 스케일 방식 확정 |
| **M1a** | 캔버스 조작: 도형/이미지 선택·이동·리사이즈(회전 포함 역변환)·회전, 다중 선택 바운딩 박스, 스마트 가이드 스냅, §3 커밋 경계, Rust Undo/Redo, 썸네일 | 텍스트 없이 슬라이드 구성 + Undo 동작 |
| **M1b** | 텍스트: Tiptap 편집 모드·커밋, 붙여넣기 정리 / 프로젝트 파일 저장·로드 | 텍스트 포함 문서 저장→재열기 무손실 |
| **M2** | 스타일·효과 프리셋, 속성 패널(슬라이더 임시 상태 포함) | |
| **M3** | 애니메이션·타임라인·전환, 발표 모드, HTML 내보내기 완성(소스 내장·왕복 열기) | 내보낸 HTML 재열기로 편집 가능 |
| **M4** | 패키징(MSI/NSIS), 샘플 템플릿, v0.1 릴리스 | |

## 14. 변경 이력
- **v1.0.0 (2026-12-13)**: 스키마 v2(`min_reader_version`) 및 v1→v2 마이그레이션, `sf-asset://` 커스텀 프로토콜·증분 슬라이드 렌더링·비동기 `spawn_blocking` I/O, Rust 측 파일 대화상자/허용 목록 보안 경계, 대형 파일 모듈 분리(`model/`, `export/html/`, `export/shapes/`, `import/pptx/`, `ui/src/styles/`), `slideflow-mcp`·폴더형 `.zip`/PDF/이미지 내보내기·`.pptx` 가져오기, clippy·UI/런타임 자동 테스트 및 CI 통합.
- **v0.3 (2026-12-10)**: SlideFlow/`.sflow`/React 확정, §2.1 저장소 구조, §2.2 DOM 계약.
- **v0.2 (2026-12-10)**: §3 상태 경계 신설, §5 왕복 편집·포맷 역할 구분, §6 폰트/이미지 정책, §7 M0 렌더링 검증, §10 Tiptap 모드 분리, MIT 런타임 확정, M1 → M1a/M1b 분할, `ppt` 없는 이름 원칙.
- v0.1 (2026-12-10): 초안.

## 참고
- [Tauri 릴리스 (v2.12)](https://v2.tauri.app/release/tauri/v2.12.0/)
- [Windows GUI in Rust — WinUI, winit, egui, iced, Slint](https://rust-pc.github.io/rust-windows-gui.html)
- [Are we GUI Yet?](https://areweguiyet.com/)

# SlideFlow 런타임 (MIT)

SlideFlow가 내보낸 단일 HTML 안에 그대로 들어가는 발표 런타임이다. 에디터 미리보기도 같은 코드를 쓴다.

- `slideflow-runtime.js` — 스테이지 스케일링, 슬라이드 네비게이션, 전환, 애니메이션 시퀀서 (바닐라 JS, 의존성 없음)
- `slideflow-runtime.css` — 덱/스테이지/슬라이드 기본 스타일 + 효과 프리셋(`sf-fx-glass`, `sf-fx-neon`, `sf-fx-gradient-text`)

core의 HTML 내보내기는 이 두 파일을 **이 경로 그대로** 읽어 인라인한다. 번들러 단계는 없다.

## 라이선스와 출력물

이 디렉터리(`runtime/`)는 **MIT 라이선스**다 ([LICENSE](LICENSE)). 저장소의 나머지(에디터, core)는 GPL-3.0이지만,
사용자가 SlideFlow로 만든 출력물(HTML)에는 MIT인 이 런타임만 들어가므로 **출력물에는 GPL이 적용되지 않는다.**
출력물을 배포할 때 런타임 소스 상단의 저작권·라이선스 헤더만 남겨 두면 된다.

## 마크업 계약

[docs/DESIGN.md §2.2](../docs/DESIGN.md) 가 원본이다. 요약:

```html
<div class="sf-deck" data-width="1920" data-height="1080">
  <section class="sf-slide" data-slide-id="s1" data-transition="fade" data-transition-duration="500">
    <div class="sf-el sf-text" style="left:120px;top:80px;width:800px;height:200px"
         data-anim="fade-in" data-anim-trigger="on-click" data-anim-duration="600">...</div>
    <aside class="sf-notes" hidden>발표자 노트</aside>
  </section>
</div>
```

런타임이 `.sf-deck` 의 슬라이드들을 `.sf-stage` 로 감싸고 화면 크기에 맞게 스케일한다.
애니메이션 순서는 `data-anim-order` 가 있으면 그 값, 없으면 문서 순서. 슬라이드 배경 이미지 `img.sf-bg` 는 애니메이션 대상이 아니다.

스케일 방식 기본값은 `transform: scale()` + 장치 픽셀 스냅이다. zoom/units는 화면 크기에서 다시 레이아웃해
줄바꿈이 바뀌기 때문이다. 근거와 소프트웨어 합성 위험은 [tests/findings/scale-glass-2026-12-10.md](tests/findings/scale-glass-2026-12-10.md).

| 항목 | 값 |
|---|---|
| 등장 프리셋 | `fade-in`, `slide-in-left\|right\|up\|down`, `zoom-in`, `blur-in`, `typewriter` |
| 퇴장/강조 | `fade-out`, `slide-out-*`, `zoom-out`, `blur-out`, `typewriter-out` / `pulse`, `shake`, `glow`, `spin`, `grow` |
| 트리거 | `on-click`(새 클릭 단계), `with-previous`(직전과 동시), `after-previous`(직전이 끝난 뒤) |
| 전환 | `none`, `fade`, `slide`(밀어내기), `zoom`, `wipe`, `cover`, `reveal`, `flip`, `blur` (`data-transition-easing` 선택) |

### 계약 확장 (v0.0.2, 모두 선택 — 없으면 v0.0.1과 같게 동작)

| 위치 | 속성 | 의미 |
|---|---|---|
| `.sf-deck` | `data-loop="true"` | 마지막 슬라이드 다음에 처음으로 (Esc 까지 반복). 없으면 끝에서 `sf:end` 이벤트 |
| `.sf-slide` | `data-hidden="true"` | 숨긴 슬라이드. 탐색 목록에서 빠진다 (DOM과 소스 JSON에는 남음) |
| `.sf-slide` | `data-transition-direction` | 새 슬라이드가 들어오는 쪽: `from-right`(기본) `from-left` `from-bottom` `from-top`. 뒤로 가기면 반대. slide/cover/reveal/wipe/flip 에 적용 |
| `.sf-slide` | `data-transition-sound` | `chime` `click` `whoosh` `pop` `bell` — WebAudio 로 합성 (음원 파일 없음) |
| `.sf-slide` | `data-advance-click="false"` | 마우스 클릭으로 넘기지 않음 (키보드는 동작) |
| `.sf-slide` | `data-advance-after="ms"` | 슬라이드 진입(전환·자동 단계 포함) 뒤, 그리고 각 클릭 단계가 끝난 뒤 ms 가 지나면 자동으로 `next()` |
| `.sf-el` | `data-anims='[…]'` | 요소 하나에 애니메이션 여러 개: `[{"preset","trigger","delay","duration","easing","order"}]`. 있으면 단일 `data-anim*` 보다 우선 |

### 계약 확장 (v0.0.3, 선택)

| 위치 | 속성 | 의미 |
|---|---|---|
| `.sf-deck` | `data-fit="fill"` | 화면비가 슬라이드와 달라도 검은 여백 없이 화면을 채운다. 배율은 그대로 두고 스테이지를 화면 비율로 넓힌 뒤, 넓어진 만큼(스테이지 px)을 덱의 `--sf-dx` `--sf-dy` 에 넣는다. `units` 배율 모드에서는 레터박스로 보인다 |
| `.sf-el` | `data-ax="left\|center\|right\|stretch"` `data-ay="top\|middle\|bottom\|stretch"` | 채우기 때의 위치 기준. 없으면 `center`/`middle`: 가운데 영역 안 절대 위치. `left`·`top` 은 그대로, `right`·`bottom` 은 넓어진 만큼, `center`·`middle` 은 절반 옮긴다 |
| `.sf-el` | `style="--sf-ew:Npx; --sf-eh:Npx"` | `stretch` 일 때 원래 너비·높이. 여기에 넓어진 만큼을 더한다 |

애니메이션 순서: core 는 슬라이드 안 모든 애니메이션을 (`Animation.order`, 요소 z 순서, 요소 안 인덱스) 로 정렬한 **순번**을
`data-anim-order`(단일 속성, 요소에서 가장 먼저 재생되는 애니메이션) 와 `data-anims[].order` 에 넣는다. 런타임은 순번으로
요소를 가로질러 정렬한다. 요소의 대기 상태(`sf-pending`)는 그 요소의 첫 애니메이션이 등장일 때만 붙는다.

첫 `on-click` 이전의 `with/after-previous` 항목은 슬라이드에 들어올 때 자동 재생된다.
`prefers-reduced-motion: reduce` 이면 전환과 애니메이션 없이 끝 상태로 바로 보인다.

### 효과 프리셋 CSS 변수

| 클래스 | 변수 (기본값) |
|---|---|
| `sf-fx-glass` | `--sf-glass-blur` (24px), `--sf-glass-saturate` (1.6), `--sf-glass-tint` (rgba(255,255,255,.14)), `--sf-glass-border` (rgba(255,255,255,.38)), `--sf-glass-radius` (24px), `--sf-glass-shadow` |
| `sf-fx-neon` | `--sf-neon-color` (#3cf), `--sf-neon-size` (16px) |
| `sf-fx-gradient-text` | `--sf-gradient` (linear-gradient(90deg, #7f5af0, #2cb67d)) |

글래스 대체: `backdrop-filter` 를 지원하지 않거나, 런타임이 소프트웨어 렌더링(SwiftShader·Microsoft Basic Render Driver·llvmpipe, WebGL 없음)을 감지하면 `<html>` 에 `sf-lowfx` 를 붙이고 블러 없이 `--sf-glass-tint` 색을 불투명도 0.85 로 진하게 칠한다. `SlideFlow.lowEffects` 로 확인할 수 있다.

### 런타임 옵션 (계약 밖, 생략 가능)

`.sf-deck` 속성: `data-scale-mode="transform|zoom|units"`, `data-snap="false"`, `data-keyboard="false"`,
`data-click="false"`, `data-hash="false"`, `data-debug`(텍스트 박스 넘침 콘솔 경고), `data-manual`(자동 초기화 끔).

## 조작

→ ↓ Space Enter PageDown: 다음 · ← ↑ Backspace PageUp: 이전 · Home/End · F: 전체 화면 · 클릭: 다음 · 터치 스와이프.
재생 중에 "다음"을 누르면 그 단계를 끝 상태로 건너뛴다. URL 해시 `#/3` 으로 슬라이드를 지정한다.

## 발표 중 도구 (`slideflow-tools.js` / `.css`, 선택)

같은 MIT 이고 의존성이 없다. 런타임**보다 먼저** 실어 두면 덱이 만들어질 때 붙는다
(늦게 실려도 이미 만든 덱에 붙는다). SlideFlow 내보내기는 쇼 설정의 "발표 도구"가 켜져 있으면 넣는다.

| 키 | 동작 |
|---|---|
| Ctrl+L / Ctrl+P / Ctrl+I / Ctrl+E | 레이저 포인터 / 펜 / 형광펜 / 지우개 (다시 누르거나 Esc·Ctrl+A 면 화살표) |
| E | 이 슬라이드의 잉크 모두 지우기 (잉크는 슬라이드마다 기억) |
| B 또는 . / W 또는 , | 검은 화면 / 흰 화면 (아무 키나 누르면 돌아옴) |
| G 또는 - | 모든 슬라이드 보기 (방향키·Enter·클릭으로 이동, Esc 로 닫기) |
| Z | 슬라이드 확대 (누른 곳을 2배로, 다시 누르거나 Esc 로 원래대로) |
| 숫자 + Enter | 그 번호 슬라이드로 |
| S | 발표자 보기 창 (현재·다음 슬라이드, 노트와 글자 크기, 경과 시간·시각) |

마우스를 움직이면 왼쪽 아래에 도구 모음(이전·다음·펜 메뉴·레이저·모든 슬라이드·확대·검은/흰 화면·발표자 보기)이 잠깐 보인다.
덱 속성: `data-tools="false"`(끄기), `data-pen-color`, `data-laser-color`. 옵션: `SlideFlow.init(el, { tools: false })`
또는 `{ tools: { toolbar: false, speakerView: false, mirror: true } }` (`mirror`: 다른 창이 조종하는 화면, 입력 없음).

```js
deck.tools.setMode('pen'); deck.tools.blank('black'); deck.tools.openOverview();
deck.tools.ink();          // [{ slideId, strokes: [{ tool, color, width, points: [[x, y], …] }] }] (스테이지 px)
el.addEventListener('sf:tool', e => other.tools.apply(e.detail)); // 다른 화면에 잉크·레이저·검은 화면을 그대로
```

## JS API (에디터 미리보기용)

```js
const deck = SlideFlow.init(el, { scaleMode: 'transform', keyboard: false, hash: false });
deck.next(); deck.prev(); deck.goTo(2, { atEnd: true, instant: true });
deck.render(slideIndex, stepsDone);   // 특정 단계 상태를 즉시 표시
deck.state();                          // { index, step, steps, total, scale, slideId }
SlideFlow.init(el, { autoAdvance: false, sound: false, loop: true }); // 자동 넘김·소리 끄기, 반복
deck.slides();                         // 탐색 목록의 슬라이드 요소 (숨긴 슬라이드 제외)
deck.layout(); deck.destroy();
el.addEventListener('sf:slidechange', e => e.detail);   // 그 밖에 sf:step, sf:layout, sf:end
```

## 테스트

```sh
google-chrome --headless=new --dump-dom --virtual-time-budget=3000 runtime/tests/runtime.test.html
```

`<pre id="out">` 와 문서 제목에 `PASS n` / `FAIL n/m` 이 기록된다. 데모: `examples/demo.html`.

스케일 × 글래스 회귀 테스트 (§7): `tests/scale-glass.html` 을 브라우저로 열거나
`NODE_PATH=<playwright-core> node tests/scale-glass-capture.cjs out && node tests/scale-glass-analyze.cjs out`.

## 효과 모듈 (`effects/`, 선택형)

HTML/JS 라서 가능한 효과. 본 런타임과 같은 MIT. core 내보내기(`crates/slideflow-core/src/export/effects.rs`)는
**문서가 실제로 쓰는 모듈만** 인라인한다 — 효과가 없으면 출력에 0 바이트가 더해진다.
모듈은 본 런타임을 고치지 않고 붙는다: `SlideFlowFx`(fx-base.js) 가 슬라이드·요소 클래스
(`sf-current` / `sf-leaving` / `sf-pending` / `sf-gone`) 변화를 `MutationObserver` 로 보고 효과를 켜고 끄며,
전환은 `sf:slidechange` 이벤트를 듣는다.
에디터(CSP 로 인라인 스크립트 금지)는 같은 파일을 `ui/src/effects/runtime.ts` 로 번들해 싣고, 새로 생긴 `.sf-deck`
(슬라이드 쇼·캔버스 위 미리 보기)에 `SlideFlowFx.attach(deck)` 를, 덱이 사라지면 `detach(deck)` 를 자동으로 부른다.

| 모듈 | 포함 조건 | 내용 |
|---|---|---|
| `fx-base.js` | 아래 중 하나라도 | 등록·켜고 끄기, canvas rAF 루프, 포인터 위치 |
| `ambient.js/.css` | 슬라이드 `ambient` | gradient, aurora, mesh, grain(CSS) / dots, snow, bokeh, stars, confetti(canvas 2D), 노이즈, 마우스 시차 |
| `scene3d.js` | ambient `shapes3d`/`particles3d` | 3D 와이어프레임 다면체, 3D 입자 필드 |
| `motion.js/.css` | 요소 `motion`/`keyframes`/`motionPath`/`tilt`/`extrude(spin)` | 상시 모션, 키프레임, 이동 경로, 3D 기울이기, 입체 회전 |
| `text.js/.css` | 요소 `textEffect`/`drawOn` | 글자·단어 쪼개기, 타자기+커서, 스크램블, 숫자 카운트업, SVG 선 그리기 |
| `transitions3d.js/.css` | 전환 `morph`/`cube`/`flip3d`/`tilt` | 모프(FLIP), CSS 3D 정육면체·뒤집기·기울기 |

### 마크업 계약 (추가분, 모두 생략 가능)

```html
<section class="sf-slide" data-transition="morph|cube|flip3d|tilt" ...>
  <!-- 배경 이미지 다음, 요소 앞. 인라인 style 은 정지 화면(에디터·reduced-motion·JS 없음) -->
  <div class="sf-ambient" aria-hidden="true" data-ambient="aurora" data-ambient-colors="#a,#b,#c"
       data-ambient-speed="1" data-ambient-density="0.5" [data-ambient-grain] [data-ambient-parallax] style="...">
    [<div class="sf-ambient-static" style="..."></div>]   <!-- 입자류 정지 힌트, 실행 중엔 숨김 -->
    [<div class="sf-ambient-grain" style="..."></div>]
  </div>
  <div class="sf-el ..." data-fx-motion="float|pulse|glow|spin|sway" data-fx-motion-speed="1" data-fx-motion-amount="0.5" [data-fx-motion-color]
       data-fx-text="split-letters|split-words|typewriter|scramble|count-up" data-fx-text-stagger="0" data-fx-text-duration="1200"
       data-fx-draw="1200"
       data-fx-keyframes='{"d":ms,"r":반복,"e":easing,"f":[[offset,x,y,scale,rotate,opacity],…]}'
       data-fx-path='{"d":ms,"r":반복,"a":진행방향회전,"e":easing,"p":[[dx,dy],…]}'
       data-fx-morph="짝 키" data-fx-tilt="최대각"
       class="sf-fx-extrude" [data-fx-extrude="spin"]>…</div>
</section>
```

- 요소 모션은 CSS 개별 변환 속성(`translate`/`scale`/`rotate`)만 쓴다 → 요소 회전(`transform`)·등장 애니메이션과 겹치지 않는다.
  모션·키프레임·경로는 등장 애니메이션이 **끝난 뒤** 시작, 텍스트 효과·선 그리기는 요소가 나타나는 순간 시작.
- 3D 전환: 본 런타임은 모르는 전환 이름을 fade 로 재생한다. transitions3d 가 그 fade 를 취소하고 같은 길이로 다시 재생한다
  (자동 재생 타이밍 유지). 모프는 연속한 두 슬라이드에서 `data-fx-morph` 가 같은 요소끼리 위치·크기·회전을 보간한다.
- 돌출 텍스트 그림자(`text-shadow`)는 core 가 인라인으로 쓰므로 회전이 없으면 모듈이 필요 없다.

### 성능·접근성

- `prefers-reduced-motion: reduce` → 앰비언트 CSS 애니메이션 끔, canvas 는 한 프레임만, 요소 모션·텍스트 효과 끔, 키프레임·경로는 끝 상태만, 3D 전환 없음.
- 보이지 않는 슬라이드의 효과는 멈춘다(canvas 루프 종료, CSS `animation-play-state: paused`). 탭이 숨으면 rAF 도 멈춘다.
- 입자 상한: dots 140, snow 260, bokeh 40, stars 300, confetti 220, 3D 도형 16, 3D 입자 1400. canvas 해상도는 화면 배율×DPR(최대 1.5)로 줄인다.
- 효과는 모두 canvas 2D·CSS 로 그린다 → WebGL 이 없거나 소프트웨어 렌더링(GPU 없는 PC, WebView2 폴백)이어도 같은 모습.

### 3D 효과: three.js 를 넣지 않은 이유

three.js(MIT) 최소 빌드도 ES 모듈 두 개(`three.module.min.js` + `three.core.min.js`) 합쳐 약 700 KB 이고,
단일 HTML 인라인에는 import map/Blob 우회가 필요하며 WebGL 이 없는 PC 에서는 아예 그려지지 않는다.
SlideFlow 가 쓰는 3D(떠다니는 다면체, 입자 필드, 입체 회전 텍스트, 3D 전환)는 원근 투영 몇 줄의 canvas 2D 와 CSS 3D 로 충분해서
직접 구현했다 (`scene3d.js` 5.5 KB). 나중에 조명·메시가 필요한 장면이 생기면 같은 방식으로 `effects/vendor/` 에 고정 버전을
넣고 해당 효과가 있을 때만 인라인하면 된다 (CDN 금지 — 내보낸 파일은 오프라인에서 돌아야 한다).

### 크기 (인라인되는 원문 기준, 압축 전 / gzip)

| | 바이트 |
|---|---|
| 본 런타임 JS+CSS (항상) | 42.9 KB / – |
| fx-base | 9.1 KB / 3.6 KB |
| ambient | 12.4 KB / 4.0 KB |
| scene3d | 5.5 KB / 2.2 KB |
| motion | 8.1 KB / 2.8 KB |
| text | 8.0 KB / 3.0 KB |
| transitions3d | 5.8 KB / 2.2 KB |
| 효과 모듈 전부 | 49.0 KB / 14.2 KB |

샘플: `samples/effects-demo.json` (5장, 효과 전부) → 소스 JSON 없이 101 KB, 같은 문서에서 효과만 뺀 것 49 KB.
three.js 를 넣었다면 +약 700 KB.

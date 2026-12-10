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

### 런타임 옵션 (계약 밖, 생략 가능)

`.sf-deck` 속성: `data-scale-mode="transform|zoom|units"`, `data-snap="false"`, `data-keyboard="false"`,
`data-click="false"`, `data-hash="false"`, `data-debug`(텍스트 박스 넘침 콘솔 경고), `data-manual`(자동 초기화 끔).

## 조작

→ ↓ Space Enter PageDown: 다음 · ← ↑ Backspace PageUp: 이전 · Home/End · F: 전체 화면 · 클릭: 다음 · 터치 스와이프.
재생 중에 "다음"을 누르면 그 단계를 끝 상태로 건너뛴다. URL 해시 `#/3` 으로 슬라이드를 지정한다.

## JS API (에디터 미리보기용)

```js
const deck = SlideFlow.init(el, { scaleMode: 'transform', keyboard: false, hash: false });
deck.next(); deck.prev(); deck.goTo(2, { atEnd: true, instant: true });
deck.render(slideIndex, stepsDone);   // 특정 단계 상태를 즉시 표시
deck.state();                          // { index, step, steps, total, scale, slideId }
SlideFlow.init(el, { autoAdvance: false, sound: false, loop: true }); // 자동 넘김·소리 끄기, 반복
deck.layout(); deck.destroy();
el.addEventListener('sf:slidechange', e => e.detail);   // 그 밖에 sf:step, sf:layout, sf:end
```

## 테스트

```sh
google-chrome --headless=new --dump-dom --virtual-time-budget=3000 runtime/tests/runtime.test.html
```

`<pre id="out">` 와 문서 제목에 `PASS n` / `FAIL n/m` 이 기록된다. 데모: `examples/demo.html`.

스케일 × 글래스 회귀 테스트 (§7): `tests/scale-glass.html` 을 브라우저로 열거나
`NODE_PATH=<playwright-core> node tests/scale-glass-capture.cjs out && python3 -I tests/scale-glass-analyze.py out`.

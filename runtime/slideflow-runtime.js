/*!
 * SlideFlow runtime v0.0.2
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 이 파일은 SlideFlow가 내보낸 HTML에 그대로 삽입된다.
 * 앱 본체(GPL-3.0)와 달리 MIT이므로 사용자의 출력물에는 GPL이 적용되지 않는다.
 *
 * 역할: 고정 크기 스테이지 스케일링, 슬라이드 네비게이션, 전환, 요소 애니메이션 시퀀서.
 * 외부 라이브러리 없이 CSS + Web Animations API만 쓴다. 에디터 미리보기도 같은 코드를 쓴다.
 *
 * 마크업 계약: docs/DESIGN.md §2.2 (core 내보내기 ↔ runtime)
 *   <div class="sf-deck" data-width="1920" data-height="1080">
 *     <section class="sf-slide" data-slide-id="s1" data-transition="fade" data-transition-duration="500">
 *       <div class="sf-el sf-text" style="left:..px;top:..px;width:..px;height:..px"
 *            data-anim="fade-in" data-anim-trigger="on-click|with-previous|after-previous"
 *            data-anim-delay="0" data-anim-duration="600" data-anim-easing="ease-out">...</div>
 *       <aside class="sf-notes" hidden>...</aside>
 *     </section>
 *   </div>
 * 런타임이 .sf-deck 자식 슬라이드를 .sf-stage 로 감싼다 (core는 stage를 만들 필요 없음).
 *
 * 런타임 전용 옵션 속성 (계약 밖, 없어도 동작):
 *   .sf-deck: data-scale-mode="transform|zoom|units", data-snap="false", data-keyboard="false",
 *             data-click="false", data-hash="false", data-debug, data-manual
 *   .sf-el:   data-anim-iterations, data-anim-distance, data-anim-color
 *   (data-anim-order 와 img.sf-bg 는 core가 출력: 순서는 data-anim-order 우선, sf-bg 는 애니메이션 대상 아님)
 *   추가 프리셋: 퇴장(fade-out, slide-out-*, zoom-out, blur-out), 강조(pulse, shake, glow, spin, grow),
 *   움직이기(move-to: data-anims 항목의 to {x, y, sx, sy, r, o} 상태로 옮겨 가고 유지)
 *
 * 계약 확장 (v0.0.2, 모두 생략 가능 — 없으면 v0.0.1 과 같게 동작):
 *   .sf-deck:  data-loop="true"                 마지막 슬라이드 다음에 처음으로
 *   .sf-slide: data-hidden="true"               숨긴 슬라이드: 탐색에서 건너뜀
 *              data-transition-direction       from-right(기본)|from-left|from-bottom|from-top
 *              data-transition-sound           chime|click|whoosh|pop|bell (WebAudio 합성)
 *              data-advance-click="false"      마우스 클릭으로 넘기지 않음 (키보드는 동작)
 *              data-advance-after="ms"         슬라이드 진입·각 단계가 끝난 뒤 ms 후 자동으로 다음
 *              전환 추가: wipe, cover, reveal, flip, blur
 *   .sf-el:    data-anims='[{"preset","trigger","delay","duration","easing","order"}, …]'
 *              요소 하나에 애니메이션 여러 개. 있으면 data-anim* 단일 속성보다 우선.
 *              order 는 슬라이드 전체 순번 (요소를 가로질러 정렬).
 *
 * 계약 확장 (v0.0.3, 생략 가능):
 *   .sf-deck:  data-fit="fill"                  화면비가 달라도 검은 여백 없이 화면을 채운다.
 *              스테이지를 화면 비율로 넓히고 넓어진 만큼을 --sf-dx/--sf-dy(px)로 알린다.
 *              (units 배율 모드에서는 지원하지 않고 레터박스로 보인다)
 *   .sf-el:    data-ax="left|center|right|stretch" data-ay="top|middle|bottom|stretch"
 *              채우기 때의 위치 기준. 없으면 center/middle (가운데 영역 안의 절대 위치).
 *              stretch 는 --sf-ew/--sf-eh(원래 너비·높이 px)에 늘어난 만큼을 더한다.
 */
(function (global) {
  'use strict';

  var VERSION = '0.0.2';

  /* ───────────────────────── 애니메이션 프리셋 ───────────────────────── */

  function slideOffset(el, dir) {
    var dist = num(el.getAttribute('data-anim-distance'), 120);
    switch (dir || 'up') {
      case 'left': return 'translate(' + -dist + 'px, 0)';
      case 'right': return 'translate(' + dist + 'px, 0)';
      case 'down': return 'translate(0, ' + -dist + 'px)';
      default: return 'translate(0, ' + dist + 'px)'; // up: 아래에서 위로
    }
  }

  // 등장 프리셋. 퇴장 프리셋은 같은 keyframes를 뒤집어 만든다.
  var ENTRANCES = {
    fade: function () {
      return { keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 500, easing: 'ease-out' };
    },
    slide: function (el, dir) {
      return {
        keyframes: [
          { opacity: 0, transform: slideOffset(el, dir) },
          { opacity: 1, transform: 'none' }
        ],
        duration: 600,
        easing: 'cubic-bezier(.2,.8,.2,1)'
      };
    },
    zoom: function () {
      return {
        keyframes: [
          { opacity: 0, transform: 'scale(.6)' },
          { opacity: 1, transform: 'none' }
        ],
        duration: 500,
        easing: 'cubic-bezier(.2,.8,.2,1)'
      };
    },
    blur: function () {
      return {
        keyframes: [
          { opacity: 0, filter: 'blur(24px)' },
          { opacity: 1, filter: 'blur(0px)' }
        ],
        duration: 700,
        easing: 'ease-out'
      };
    },
    typewriter: function (el) {
      var n = Math.max(1, (el.textContent || '').trim().length);
      return {
        keyframes: [
          { clipPath: 'inset(0 100% 0 0)' },
          { clipPath: 'inset(0 0% 0 0)' }
        ],
        duration: Math.min(4000, 40 * n),
        easing: 'steps(' + n + ', end)'
      };
    }
  };

  var EMPHASES = {
    pulse: function () {
      return {
        keyframes: [{ transform: 'none' }, { transform: 'scale(1.08)' }, { transform: 'none' }],
        duration: 600,
        easing: 'ease-in-out'
      };
    },
    shake: function () {
      return {
        keyframes: [
          { transform: 'none' },
          { transform: 'translateX(-14px)' },
          { transform: 'translateX(14px)' },
          { transform: 'translateX(-9px)' },
          { transform: 'translateX(9px)' },
          { transform: 'none' }
        ],
        duration: 500,
        easing: 'ease-in-out'
      };
    },
    glow: function (el) {
      var c = el.getAttribute('data-anim-color') || 'rgba(255,255,255,.85)';
      return {
        keyframes: [
          { filter: 'drop-shadow(0 0 0 transparent)' },
          { filter: 'drop-shadow(0 0 28px ' + c + ')' },
          { filter: 'drop-shadow(0 0 0 transparent)' }
        ],
        duration: 1200,
        easing: 'ease-in-out'
      };
    },
    spin: function () {
      return {
        keyframes: [{ transform: 'rotate(0deg)' }, { transform: 'rotate(360deg)' }],
        duration: 1000,
        easing: 'ease-in-out'
      };
    },
    grow: function () {
      return {
        keyframes: [
          { transform: 'none' },
          { transform: 'scale(1.25)', offset: 0.4 },
          { transform: 'scale(1.25)', offset: 0.7 },
          { transform: 'none' }
        ],
        duration: 1200,
        easing: 'ease-in-out'
      };
    }
  };

  /**
   * 프리셋 이름 → { kind, keyframes, duration, easing }
   * fade-in, zoom-in, blur-in, slide-in-<dir>, typewriter / *-out / pulse, shake, glow
   */
  function resolvePreset(name, el) {
    name = name || '';
    if (ENTRANCES[name]) return assign(ENTRANCES[name](el), { kind: 'entrance' });
    var m = /^([a-z]+)-(in|out)(?:-(left|right|up|down))?$/.exec(name);
    if (m && ENTRANCES[m[1]] && (m[1] === 'slide') === !!m[3]) {
      var def = ENTRANCES[m[1]](el, m[3]);
      if (m[2] === 'out') {
        def.keyframes = def.keyframes.slice().reverse();
        def.easing = def.easing === 'ease-out' ? 'ease-in' : def.easing;
        return assign(def, { kind: 'exit' });
      }
      return assign(def, { kind: 'entrance' });
    }
    if (EMPHASES[name]) return assign(EMPHASES[name](el), { kind: 'emphasis' });
    return null;
  }

  /* ───────────────────────── 유틸 ───────────────────────── */

  function num(v, d) {
    var n = parseFloat(v);
    return isFinite(n) ? n : d;
  }
  function assign(a, b) {
    for (var k in b) if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k];
    return a;
  }
  function toArray(list) {
    return Array.prototype.slice.call(list);
  }
  function reducedMotion() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }

  /* ───────────────────────── 시퀀스 구성 ─────────────────────────
   * 트리거 규칙 (설계 문서 §8):
   *   on-click       — 새 클릭 단계를 시작한다. 단계 안에서 시작 시각 0.
   *   with-previous  — 직전 항목과 같은 시각에 시작한다.
   *   after-previous — 직전 항목이 끝난 뒤 시작한다.
   * 첫 on-click 이전의 with/after 항목은 슬라이드 진입 시 자동 재생되는 단계(auto)가 된다.
   * 순서는 data-anim-order(있으면) → 문서 순서. data-anims 목록의 각 항목은 자기 order 를 쓴다.
   */
  function animEntries(slide) {
    var entries = [];
    toArray(slide.querySelectorAll('.sf-el[data-anim], .sf-el[data-anims]')).forEach(function (el, i) {
      var list = null;
      var raw = el.getAttribute('data-anims');
      if (raw) {
        try {
          list = JSON.parse(raw);
        } catch (e) {
          warn('data-anims JSON 오류', el);
        }
      }
      if (Array.isArray(list)) {
        list.forEach(function (a, j) {
          if (!a || typeof a !== 'object') return;
          entries.push({
            el: el, i: i, j: j, order: num(a.order, Infinity), name: a.preset, trigger: a.trigger,
            delay: a.delay, duration: a.duration, easing: a.easing, to: a.to
          });
        });
      } else if (el.hasAttribute('data-anim')) {
        entries.push({
          el: el, i: i, j: 0,
          order: num(el.getAttribute('data-anim-order'), Infinity),
          name: el.getAttribute('data-anim'),
          trigger: el.getAttribute('data-anim-trigger'),
          delay: el.getAttribute('data-anim-delay'),
          duration: el.getAttribute('data-anim-duration'),
          easing: el.getAttribute('data-anim-easing')
        });
      }
    });
    return entries.sort(function (a, b) {
      return a.order !== b.order ? a.order - b.order : a.i !== b.i ? a.i - b.i : a.j - b.j;
    });
  }

  function buildSteps(slide) {
    var steps = [];
    var cur = null;
    var prevStart = 0;
    var prevEnd = 0;

    var moved = []; // move-to: 요소별 마지막 도착 상태 [{ el, st }]

    animEntries(slide).forEach(function (en) {
      var el = en.el;
      var name = en.name;
      if (!name || name === 'none') return;
      var def = name === 'move-to' ? moveDef(el, en.to, moved) : resolvePreset(name, el);
      if (!def) {
        warn('알 수 없는 애니메이션 프리셋: ' + name, el);
        return;
      }
      var trigger = en.trigger || 'on-click';
      if (trigger === 'on-click' || !cur) {
        cur = { items: [], auto: trigger !== 'on-click' };
        steps.push(cur);
        prevStart = 0;
        prevEnd = 0;
      }
      var duration = num(en.duration, def.duration);
      var delay = num(en.delay, 0);
      var iterations = num(el.getAttribute('data-anim-iterations'), 1);
      var base = trigger === 'after-previous' ? prevEnd : trigger === 'with-previous' ? prevStart : 0;
      var start = base + delay;
      cur.items.push({
        el: el,
        def: def,
        start: start,
        duration: duration,
        iterations: iterations,
        easing: en.easing || def.easing
      });
      prevStart = start;
      prevEnd = start + duration * (iterations === Infinity ? 1 : iterations);
    });
    return steps;
  }

  /* 요소 자체 회전(도). 단일 HTML 은 style 속성에, zip 내보내기는 css/style.css 에 있다. */
  function baseRotation(el) {
    var base = /rotate\((-?[\d.]+)deg\)/.exec(el.style.transform || '');
    if (base) return parseFloat(base[1]);
    var m = /^matrix\(([^,]+),([^,]+)/.exec(getComputedStyle(el).transform || '');
    return m ? Math.round((Math.atan2(parseFloat(m[2]), parseFloat(m[1])) * 180) / Math.PI * 1000) / 1000 : 0;
  }

  /* move-to: 앞 움직임이 끝난 상태 → 이번 도착 상태. 상태는 원래 자리 기준이고 요소 자체 회전을 더한다. */
  function moveDef(el, to, moved) {
    if (!to || typeof to !== 'object') return null;
    var rec = null;
    for (var i = 0; i < moved.length; i++) if (moved[i].el === el) rec = moved[i];
    var rot0 = baseRotation(el);
    var from = rec ? rec.st : { x: 0, y: 0, sx: 1, sy: 1, r: 0, o: 1 };
    var st = { x: num(to.x, 0), y: num(to.y, 0), sx: num(to.sx, 1), sy: num(to.sy, 1), r: num(to.r, 0), o: num(to.o, 1) };
    if (rec) rec.st = st;
    else moved.push({ el: el, st: st });
    function frame(s) {
      return {
        transform: 'translate(' + s.x + 'px,' + s.y + 'px) rotate(' + (rot0 + s.r) + 'deg) scale(' + s.sx + ',' + s.sy + ')',
        opacity: s.o
      };
    }
    return { kind: 'move', keyframes: [frame(from), frame(st)], duration: 800, easing: 'cubic-bezier(.4,0,.2,1)' };
  }

  /* ───────────────────────── 전환 keyframes ─────────────────────────
   * direction = 새 슬라이드가 들어오는 쪽. 뒤로 가기면 반대쪽.
   * 반환 { inKf: 새 슬라이드, outKf: 이전 슬라이드, fromOnTop: 이전 슬라이드를 위에 }
   */
  var DIRS = { 'from-right': [1, 0], 'from-left': [-1, 0], 'from-bottom': [0, 1], 'from-top': [0, -1] };

  function transitionKeyframes(kind, direction, backward) {
    var v = DIRS[direction] || DIRS['from-right'];
    var s = backward ? -1 : 1;
    var x = v[0] * s;
    var y = v[1] * s;
    var off = function (k) { return 'translate(' + 100 * x * k + '%,' + 100 * y * k + '%)'; };
    var P = 'perspective(2400px) ';
    switch (kind) {
      case 'slide': // 밀어내기: 새 슬라이드가 이전 슬라이드를 밀어낸다
        return {
          inKf: [{ transform: off(1) }, { transform: 'none' }],
          outKf: [{ transform: 'none' }, { transform: off(-1) }]
        };
      case 'cover': // 덮기: 새 슬라이드가 위로 들어온다
        return { inKf: [{ transform: off(1) }, { transform: 'none' }], outKf: null };
      case 'reveal': // 나타내기: 이전 슬라이드가 빠지며 아래 새 슬라이드가 드러난다
        return { inKf: null, outKf: [{ transform: 'none' }, { transform: off(-1) }], fromOnTop: true };
      case 'wipe': { // 닦아내기: 들어오는 쪽 가장자리부터 드러남
        var start = x > 0 ? 'inset(0 0 0 100%)' : x < 0 ? 'inset(0 100% 0 0)' : y > 0 ? 'inset(100% 0 0 0)' : 'inset(0 0 100% 0)';
        return { inKf: [{ clipPath: start }, { clipPath: 'inset(0 0 0 0)' }], outKf: null };
      }
      case 'flip': { // 뒤집기: 앞 절반은 이전 슬라이드가, 뒤 절반은 새 슬라이드가 돈다
        var rot = function (deg) { return y !== 0 ? P + 'rotateX(' + deg * -y + 'deg)' : P + 'rotateY(' + deg * x + 'deg)'; };
        return {
          inKf: [
            { transform: rot(90), opacity: 0 },
            { transform: rot(90), opacity: 0, offset: 0.5 },
            { transform: rot(90), opacity: 1, offset: 0.5001 },
            { transform: rot(0), opacity: 1 }
          ],
          outKf: [
            { transform: rot(0) },
            { transform: rot(-90), opacity: 1, offset: 0.5 },
            { transform: rot(-90), opacity: 0, offset: 0.5001 },
            { transform: rot(-90), opacity: 0 }
          ]
        };
      }
      case 'blur':
        return {
          inKf: [{ opacity: 0, filter: 'blur(32px)' }, { opacity: 1, filter: 'blur(0px)' }],
          outKf: [{ opacity: 1, filter: 'blur(0px)' }, { opacity: 0, filter: 'blur(32px)' }]
        };
      case 'zoom':
        return {
          inKf: [{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'none' }],
          outKf: [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.1)' }]
        };
      default: // fade (알 수 없는 값도 fade로)
        return { inKf: [{ opacity: 0 }, { opacity: 1 }], outKf: null };
    }
  }

  /** 단계 하나가 끝나는 시각 (ms) */
  function stepLength(step) {
    return step.items.reduce(function (m, it) {
      return Math.max(m, it.start + it.duration * (it.iterations === Infinity ? 1 : it.iterations));
    }, 0);
  }

  /* ───────────────────────── 전환 소리 (WebAudio 합성, 음원 파일 없음) ───────────────────────── */

  var audioCtx = null;
  function tone(ctx, t0, type, f0, f1, dur, gain) {
    var o = ctx.createOscillator();
    var g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(f0, t0);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + 0.01);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(g);
    g.connect(ctx.destination);
    o.start(t0);
    o.stop(t0 + dur + 0.02);
  }
  function noise(ctx, t0, dur, fromHz, toHz, gain) {
    var len = Math.floor(ctx.sampleRate * dur);
    var buf = ctx.createBuffer(1, len, ctx.sampleRate);
    var data = buf.getChannelData(0);
    for (var k = 0; k < len; k++) data[k] = Math.random() * 2 - 1;
    var src = ctx.createBufferSource();
    src.buffer = buf;
    var bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.Q.value = 1.2;
    bp.frequency.setValueAtTime(fromHz, t0);
    bp.frequency.exponentialRampToValueAtTime(toHz, t0 + dur);
    var g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(gain, t0 + dur * 0.4);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(bp);
    bp.connect(g);
    g.connect(ctx.destination);
    src.start(t0);
  }
  var SOUNDS = {
    chime: function (c, t) { tone(c, t, 'sine', 880, 880, 0.5, 0.2); tone(c, t + 0.12, 'sine', 1320, 1320, 0.7, 0.16); },
    click: function (c, t) { tone(c, t, 'square', 1800, 900, 0.04, 0.08); },
    whoosh: function (c, t) { noise(c, t, 0.5, 300, 3000, 0.35); },
    pop: function (c, t) { tone(c, t, 'sine', 700, 140, 0.12, 0.3); },
    bell: function (c, t) { tone(c, t, 'sine', 660, 660, 1.4, 0.2); tone(c, t, 'sine', 1650, 1650, 0.8, 0.06); }
  };
  function playSound(name) {
    var fn = SOUNDS[name];
    var AC = global.AudioContext || global.webkitAudioContext;
    if (!fn || !AC) return;
    try {
      audioCtx = audioCtx || new AC();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      fn(audioCtx, audioCtx.currentTime + 0.01);
    } catch (e) {
      warn('소리 재생 실패: ' + e.message);
    }
  }

  /* ───────────────────────── 컨트롤러 ───────────────────────── */

  /* ── 텍스트 자동 맞춤: 넘치면 글자를 줄인다 (data-autofit="shrink") ── */
  function fitText(scope) {
    toArray(scope.querySelectorAll('.sf-el[data-autofit="shrink"] > .sf-text-body')).forEach(function (body) {
      // 줄인 만큼 넓고 높게 잡은 뒤 scale 로 줄인다 (transform 은 배치에 영향이 없어 재기 쉽다)
      var set = function (z) {
        body.style.transform = z === 1 ? '' : 'scale(' + z + ')';
        body.style.transformOrigin = z === 1 ? '' : '0 0';
        body.style.width = 100 / z + '%';
        body.style.height = 100 / z + '%';
      };
      set(1);
      var fits = function () { return body.scrollHeight <= body.clientHeight + 1; };
      if (fits()) return;
      var lo = 0.2;
      var hi = 1;
      for (var k = 0; k < 8; k++) {
        var mid = (lo + hi) / 2;
        set(mid);
        if (fits()) lo = mid;
        else hi = mid;
      }
      set(lo);
    });
  }

  function Deck(root, options) {
    var opts = assign(
      {
        width: num(root.getAttribute('data-width'), 1920),
        height: num(root.getAttribute('data-height'), 1080),
        // 'transform' | 'zoom' | 'units'. transform이 기본: 모든 배율에서 줄바꿈이 1:1 레이아웃과 같다.
        // 근거: tests/findings/scale-glass-2026-12-10.md
        scaleMode: root.getAttribute('data-scale-mode') || 'transform',
        // 스테이지 위치를 장치 픽셀 경계에 맞춘다 (소수점 경계 블러 완화).
        snap: root.getAttribute('data-snap') !== 'false',
        keyboard: root.getAttribute('data-keyboard') !== 'false',
        clickToAdvance: root.getAttribute('data-click') !== 'false',
        hash: root.getAttribute('data-hash') !== 'false',
        debug: root.hasAttribute('data-debug'),
        loop: root.getAttribute('data-loop') === 'true',
        // 'letterbox' | 'fill'
        fit: root.getAttribute('data-fit') === 'fill' ? 'fill' : 'letterbox',
        // data-advance-after 자동 넘김과 전환 소리 (에디터 미리보기는 끌 수 있다)
        autoAdvance: true,
        sound: true
      },
      options || {}
    );

    var self = this;
    var stage = root.querySelector(':scope > .sf-stage');
    if (!stage) {
      // core 출력에는 stage가 없다: 슬라이드들을 stage로 감싼다.
      stage = global.document.createElement('div');
      stage.className = 'sf-stage';
      toArray(root.querySelectorAll(':scope > .sf-slide')).forEach(function (s) { stage.appendChild(s); });
      root.insertBefore(stage, root.firstChild);
    }
    // 숨긴 슬라이드(data-hidden="true")는 탐색 목록에서 뺀다 (DOM 에는 남고 보이지 않음)
    var slides = toArray(stage.querySelectorAll(':scope > .sf-slide')).filter(function (s) {
      return s.getAttribute('data-hidden') !== 'true';
    });
    if (!slides.length) slides = toArray(stage.querySelectorAll(':scope > .sf-slide')); // 모두 숨김이면 전부 보여 줌
    var steps = slides.map(buildSteps);
    fitText(stage);
    if (global.document.fonts && global.document.fonts.ready) global.document.fonts.ready.then(function () { fitText(stage); });
    var index = -1;
    var stepsDone = 0;
    var running = [];       // 현재 단계의 Animation 객체
    var transitionAnims = [];
    var autoTimer = 0;
    // 전환이 끝나면 재생할 자동 단계. 그 전에 넘기면 즉시 끝 상태로 보낸다.
    var pendingAuto = null;
    // 진행 중인 전환의 정리 함수. 다음 전환 전에 동기로 불러, 늦게 온 이벤트가 새 전환을 건드리지 않게 한다.
    var transitionCleanup = null;
    var advanceTimer = 0;
    var cleanups = [];
    var scale = 1;

    root.setAttribute('data-scale-mode', opts.scaleMode);
    root.style.setProperty('--sf-w', opts.width + 'px');
    root.style.setProperty('--sf-h', opts.height + 'px');
    root.style.setProperty('--sf-w-n', String(opts.width));
    root.style.setProperty('--sf-h-n', String(opts.height));
    if (!root.hasAttribute('tabindex')) root.setAttribute('tabindex', '0');

    /* ── 이벤트 ── */
    function emit(type, detail) {
      root.dispatchEvent(new CustomEvent('sf:' + type, { detail: detail, bubbles: true }));
    }
    function listen(target, type, fn, o) {
      target.addEventListener(type, fn, o);
      cleanups.push(function () { target.removeEventListener(type, fn, o); });
    }

    /* ── 스케일링 ── */
    function layout() {
      var cw = root.clientWidth;
      var ch = root.clientHeight;
      if (!cw || !ch) return;
      var W = opts.width;
      var H = opts.height;
      var s = Math.min(cw / W, ch / H);
      var ox = (cw - W * s) / 2;
      var oy = (ch - H * s) / 2;
      // 화면 채우기: 배율은 그대로 두고 스테이지를 화면 비율로 넓힌다.
      var fill = opts.fit === 'fill' && opts.scaleMode !== 'units';
      var dx = fill ? cw / s - W : 0;
      var dy = fill ? ch / s - H : 0;
      if (fill) {
        ox = 0;
        oy = 0;
      }
      stage.style.width = fill ? W + dx + 'px' : '';
      stage.style.height = fill ? H + dy + 'px' : '';
      root.style.setProperty('--sf-dx', dx + 'px');
      root.style.setProperty('--sf-dy', dy + 'px');
      if (opts.snap) {
        var dpr = global.devicePixelRatio || 1;
        ox = Math.round(ox * dpr) / dpr;
        oy = Math.round(oy * dpr) / dpr;
      }
      scale = s;
      root.style.setProperty('--sf-scale', String(s));
      stage.style.transform = '';
      stage.style.zoom = '';
      stage.style.left = '';
      stage.style.top = '';
      if (opts.scaleMode === 'zoom') {
        // zoom은 요소 자신의 left/top에도 적용되므로 확대 전 단위로 넣는다.
        stage.style.zoom = String(s);
        stage.style.left = ox / s + 'px';
        stage.style.top = oy / s + 'px';
      } else if (opts.scaleMode === 'units') {
        root.style.setProperty('--sf-u', s + 'px');
        stage.style.left = ox + 'px';
        stage.style.top = oy + 'px';
      } else {
        stage.style.transform = 'translate(' + ox + 'px,' + oy + 'px) scale(' + s + ')';
      }
      emit('layout', { scale: s, offsetX: ox, offsetY: oy, extraX: dx, extraY: dy });
    }

    /* ── 요소 상태 ── */
    function resetSlide(i) {
      var seen = [];
      steps[i].forEach(function (step) {
        step.items.forEach(function (it) {
          // 요소의 첫 애니메이션이 대기 상태를 정한다 (등장이면 숨겨 둠)
          if (seen.indexOf(it.el) >= 0) return;
          seen.push(it.el);
          // 런타임이 만든 애니메이션만 취소한다 (효과 모듈·CSS 상시 모션은 그대로)
          it.el.getAnimations().forEach(function (a) { if (a.sfRuntime) a.cancel(); });
          it.el.classList.remove('sf-gone');
          it.el.classList.toggle('sf-pending', it.def.kind === 'entrance');
        });
      });
    }

    /** 애니메이션을 끝 상태로 즉시 보내고, 퇴장이면 sf-gone 도 동기적으로 붙인다. */
    function finishNow(a) {
      if (a.playState === 'running' || a.playState === 'paused' || a.playState === 'idle') a.finish();
      if (a.sfExitEl) a.sfExitEl.classList.add('sf-gone');
    }

    function stopRunning() {
      clearTimeout(autoTimer);
      if (pendingAuto) {
        var p = pendingAuto;
        pendingAuto = null;
        playStep(p, true);
      }
      clearTimeout(advanceTimer);
      running.forEach(finishNow);
      running = [];
    }

    /** data-advance-after: wait ms 뒤(재생 중인 단계 길이 포함) 자동으로 다음 */
    function scheduleAdvance(wait) {
      clearTimeout(advanceTimer);
      var after = slides[index] && slides[index].getAttribute('data-advance-after');
      if (!opts.autoAdvance || after === null || after === '') return;
      advanceTimer = setTimeout(function () {
        if (isRunning()) stopRunning();
        self.next();
      }, Math.max(0, wait) + num(after, 0));
    }

    function playStep(step, instant) {
      var motion = !instant && !reducedMotion();
      step.items.forEach(function (it) {
        var el = it.el;
        el.classList.remove('sf-pending', 'sf-gone');
        var anim = el.animate(it.def.keyframes, {
          duration: motion ? it.duration : 0,
          delay: motion ? it.start : 0,
          iterations: motion ? it.iterations : 1,
          easing: it.easing,
          // 등장/퇴장은 끝 상태 유지, 강조는 원래 상태로 돌아감
          fill: it.def.kind === 'emphasis' ? 'none' : 'both'
        });
        anim.sfRuntime = true;
        if (it.def.kind === 'exit') {
          anim.sfExitEl = el;
          // finish 이벤트는 비동기다: 그 사이 reset으로 취소됐으면 무시
          anim.addEventListener('finish', function () {
            if (el.getAnimations().indexOf(anim) >= 0) el.classList.add('sf-gone');
          });
        }
        if (!motion) finishNow(anim);
        else running.push(anim);
      });
    }

    function isRunning() {
      return running.some(function (a) { return a.playState === 'running'; });
    }

    /** 슬라이드 i를 단계 n개가 끝난 상태로 즉시 맞춘다. */
    function applyState(i, n) {
      stopRunning();
      resetSlide(i);
      for (var k = 0; k < n; k++) playStep(steps[i][k], true);
      stepsDone = n;
    }

    function minSteps(i) {
      return steps[i].length && steps[i][0].auto ? 1 : 0;
    }

    /* ── 전환 ── */
    function finishTransition() {
      var anims = transitionAnims;
      transitionAnims = [];
      anims.forEach(function (a) { a.finish(); });
      if (transitionCleanup) transitionCleanup(true);
    }

    /** 전환 재생. 재생하면 길이(ms), 아니면 0. afterLeave 는 떠나는 슬라이드가 안 보이게 된 뒤 부른다. */
    function runTransition(from, to, backward, afterLeave) {
      var kind = to.getAttribute('data-transition') || 'none';
      var dur = num(to.getAttribute('data-transition-duration'), 500);
      var easing = to.getAttribute('data-transition-easing') || 'cubic-bezier(.4,0,.2,1)';
      if (!from || kind === 'none' || reducedMotion() || dur <= 0) return 0;

      var kf = transitionKeyframes(kind, to.getAttribute('data-transition-direction'), backward);
      var inKf = kf.inKf;
      var outKf = kf.outKf;

      from.classList.add('sf-leaving');
      to.style.zIndex = '1';
      if (kf.fromOnTop) from.style.zIndex = '2';
      var timing = { duration: dur, easing: easing };
      var a = inKf ? to.animate(inKf, timing) : null;
      var b = outKf ? from.animate(outKf, timing) : null;
      if (a) transitionAnims.push(a);
      if (b) transitionAnims.push(b);
      // finish·cancel 이벤트는 비동기다. 그 사이 다음 전환이 시작됐으면 (정리 함수가 바뀌었으면) 무시한다.
      var done = function (finished) {
        if (transitionCleanup !== done) return;
        transitionCleanup = null;
        from.classList.remove('sf-leaving');
        from.style.zIndex = '';
        to.style.zIndex = '';
        // 취소는 3D·모프 효과가 전환을 넘겨받은 경우라 떠나는 슬라이드가 아직 보인다. 되돌리지 않는다.
        if (finished && afterLeave) afterLeave();
      };
      transitionCleanup = done;
      var main = a || b;
      main.addEventListener('finish', function () { done(true); });
      main.addEventListener('cancel', function () { done(false); });
      return dur;
    }

    /* ── 공개 API ── */

    /**
     * 슬라이드 i로 이동.
     * options.atEnd: 모든 애니메이션이 끝난 상태로 보여 준다 (뒤로 가기).
     * options.instant: 전환·자동 재생 애니메이션 없이 즉시.
     * options.step: 클릭 단계 n 개가 끝난 상태로 보여 준다 (미리 보기).
     */
    this.goTo = function (i, options) {
      var o = options || {};
      i = Math.max(0, Math.min(slides.length - 1, i | 0));
      if (i === index && !o.force) return;
      finishTransition();
      stopRunning();

      var from = index >= 0 ? slides[index] : null;
      var to = slides[i];
      var backward = i < index;
      // 떠나는 슬라이드는 전환이 끝나 안 보이게 된 뒤 처음 상태로 되돌린다.
      // 전환 중에 되돌리면 등장 요소가 사라지고 퇴장한 요소가 다시 보인다.
      var fromIndex = index;
      var resetFrom = from && from !== to ? function () { if (slides[fromIndex] !== slides[index]) resetSlide(fromIndex); } : null;
      if (from) from.classList.remove('sf-current');
      to.classList.add('sf-current');
      index = i;

      var transDur = o.instant ? 0 : runTransition(from !== to ? from : null, to, backward, resetFrom);
      if (!transDur && resetFrom) resetFrom();
      if (!o.instant && opts.sound && from && from !== to) playSound(to.getAttribute('data-transition-sound'));

      var autoLen = 0;
      if (o.atEnd) {
        applyState(i, steps[i].length);
      } else if (typeof o.step === 'number') {
        applyState(i, Math.max(minSteps(i), Math.min(steps[i].length, o.step | 0)));
      } else {
        applyState(i, 0);
        if (steps[i].length && steps[i][0].auto) {
          if (o.instant) {
            applyState(i, 1);
          } else {
            stepsDone = 1;
            var step = steps[i][0];
            autoLen = stepLength(step);
            pendingAuto = step;
            autoTimer = setTimeout(function () {
              pendingAuto = null;
              playStep(step, false);
            }, transDur);
          }
        }
      }
      if (!o.instant) scheduleAdvance(transDur + autoLen);

      if (opts.hash && global.history && global.location) {
        var h = '#/' + (i + 1);
        if (global.location.hash !== h) global.history.replaceState(null, '', h);
      }
      emit('slidechange', { index: i, total: slides.length, step: stepsDone, slideId: to.getAttribute('data-slide-id') });
    };

    /** 다음 클릭 단계 재생, 남은 단계가 없으면 다음 슬라이드. 재생 중이면 끝까지 건너뛴다. */
    this.next = function () {
      if (transitionAnims.length) finishTransition();
      // 재생 중이거나 곧 재생될 단계가 있으면 끝 상태로 건너뛰고, 자동 넘김은 다시 건다.
      if (isRunning() || pendingAuto) {
        stopRunning();
        scheduleAdvance(0);
        return;
      }
      var list = steps[index];
      if (stepsDone < list.length) {
        stopRunning();
        var step = list[stepsDone];
        playStep(step, false);
        stepsDone++;
        scheduleAdvance(stepLength(step));
        emit('step', { index: index, step: stepsDone, total: list.length });
      } else if (index < slides.length - 1) {
        self.goTo(index + 1);
      } else if (opts.loop && slides.length > 1) {
        self.goTo(0);
      } else {
        emit('end', { index: index, total: slides.length });
      }
    };

    /** 이전 단계로 되돌림, 슬라이드 처음이면 이전 슬라이드의 끝 상태로. */
    this.prev = function () {
      finishTransition();
      if (stepsDone > minSteps(index)) {
        applyState(index, stepsDone - 1);
        emit('step', { index: index, step: stepsDone, total: steps[index].length });
      } else if (index > 0) {
        self.goTo(index - 1, { atEnd: true });
      }
    };

    /** data-slide-id 로 이동 (숨긴 슬라이드는 목록에 없어 무시) */
    this.goToId = function (id) {
      for (var k = 0; k < slides.length; k++) if (slides[k].getAttribute('data-slide-id') === id) return self.goTo(k);
    };
    /** 탐색 목록의 슬라이드 요소들 (숨긴 슬라이드 제외) */
    this.slides = function () { return slides.slice(); };
    this.first = function () { self.goTo(0); };
    this.last = function () { self.goTo(slides.length - 1); };
    this.layout = layout;
    this.state = function () {
      return {
        index: index, step: stepsDone, steps: steps[index] ? steps[index].length : 0, total: slides.length, scale: scale,
        slideId: slides[index] ? slides[index].getAttribute('data-slide-id') : null
      };
    };
    /** 에디터 미리보기용: 슬라이드 i를 단계 n개 완료 상태로 즉시 표시 */
    this.render = function (i, n) {
      self.goTo(i, { instant: true, force: true });
      applyState(index, Math.max(0, Math.min(steps[index].length, n | 0)));
    };
    this.destroy = function () {
      if (self.tools) self.tools.destroy();
      finishTransition();
      stopRunning();
      cleanups.forEach(function (fn) { fn(); });
      cleanups = [];
      delete root.__slideflow;
    };

    /* ── 입력 ── */
    if (opts.keyboard) {
      listen(global.document, 'keydown', function (e) {
        if (e.defaultPrevented || e.altKey || e.ctrlKey || e.metaKey) return;
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        // 한 페이지에 덱이 여럿이면 초점이 이 덱 안에 있을 때만 반응한다.
        var doc = global.document;
        var focused = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        if (focused ? !root.contains(focused) && focused.closest && focused.closest('.sf-deck') : doc.querySelectorAll('.sf-deck').length > 1) return;
        // 초점이 링크·버튼·미디어에 있으면 Enter·Space 는 그 요소의 몫이다.
        if ((e.key === 'Enter' || e.key === ' ') && t && t !== root && t.closest && t.closest('a[href],button,summary,video,audio,iframe,[role="button"],[role="link"]')) return;
        switch (e.key) {
          case 'ArrowRight': case 'ArrowDown': case 'PageDown': case ' ': case 'Enter':
            self.next(); break;
          case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace':
            self.prev(); break;
          case 'Home': self.first(); break;
          case 'End': self.last(); break;
          case 'f': case 'F':
            if (global.document.fullscreenElement) global.document.exitFullscreen();
            else if (root.requestFullscreen) root.requestFullscreen();
            break;
          default: return;
        }
        e.preventDefault();
      });
    }

    if (opts.clickToAdvance) {
      listen(root, 'click', function (e) {
        if (e.button !== 0) return;
        if (e.target.closest('a,button,input,textarea,select,iframe,video,[contenteditable],[data-noadvance]')) return;
        if (slides[index] && slides[index].getAttribute('data-advance-click') === 'false') return;
        self.next();
      });
    }

    // 터치 스와이프
    var touchX = null;
    listen(root, 'pointerdown', function (e) {
      if (e.pointerType === 'touch') touchX = e.clientX;
    });
    listen(root, 'pointerup', function (e) {
      if (touchX === null) return;
      var dx = e.clientX - touchX;
      touchX = null;
      if (Math.abs(dx) > 50) {
        e.preventDefault();
        if (dx < 0) self.next(); else self.prev();
      }
    });

    if (opts.hash) {
      listen(global, 'hashchange', function () {
        var n = parseHash();
        if (n !== null && n !== index) self.goTo(n);
      });
    }

    if (global.ResizeObserver) {
      var ro = new ResizeObserver(layout);
      ro.observe(root);
      cleanups.push(function () { ro.disconnect(); });
    } else {
      listen(global, 'resize', layout);
    }
    // 배율(DPR) 변경 시 스냅 위치 재계산
    if (global.matchMedia) {
      (function watchDpr() {
        var mq = global.matchMedia('(resolution: ' + (global.devicePixelRatio || 1) + 'dppx)');
        var onChange = function () { layout(); watchDpr(); };
        mq.addEventListener('change', onChange, { once: true });
        cleanups.push(function () { mq.removeEventListener('change', onChange); });
      })();
    }

    /* ── 시작 ── */
    layout();
    var startAt = opts.hash ? parseHash() : null;
    self.goTo(startAt === null ? 0 : startAt, { instant: true });
    if (opts.debug) checkOverflow(root);
    // 발표 중 도구 (slideflow-tools.js 가 함께 실렸을 때). 덱의 data-tools="false" 나 tools:false 면 끈다.
    if (global.SlideFlowTools && opts.tools !== false && root.getAttribute('data-tools') !== 'false') {
      self.tools = global.SlideFlowTools.attach(self, root, assign({ keyboard: opts.keyboard }, opts.tools || {}));
    }
    root.__slideflow = self;
  }

  function parseHash() {
    var m = /^#\/(\d+)/.exec(global.location ? global.location.hash : '');
    return m ? parseInt(m[1], 10) - 1 : null;
  }

  function warn(msg, el) {
    if (global.console) global.console.warn('[SlideFlow] ' + msg, el || '');
  }

  /** 디버그: 텍스트 박스 넘침 경고 (설계 문서 §6, 측정용) */
  function checkOverflow(root) {
    var run = function () {
      toArray(root.querySelectorAll('.sf-el.sf-text')).forEach(function (el) {
        if (el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth + 1) {
          warn('텍스트 박스 넘침 (' + el.scrollWidth + 'x' + el.scrollHeight + ' > ' + el.clientWidth + 'x' + el.clientHeight + ')', el);
        }
      });
    };
    if (global.document.fonts && global.document.fonts.ready) global.document.fonts.ready.then(run);
    else run();
  }

  /* ───────────────────────── 진입점 ───────────────────────── */

  function init(root, options) {
    if (typeof root === 'string') root = global.document.querySelector(root);
    if (!root) throw new Error('SlideFlow: 덱 요소를 찾지 못했습니다');
    if (root.__slideflow) return root.__slideflow;
    return new Deck(root, options);
  }

  /* ── 소프트웨어 렌더링 감지 ─────────────────────────────────
   * GPU 없이 그리는 환경(SwiftShader, Microsoft Basic Render Driver, llvmpipe)에서는
   * backdrop-filter 가 매우 느리거나 깨지므로 루트에 sf-lowfx 를 붙여 글래스를 대체한다. */
  function detectLowEffects() {
    try {
      var c = global.document.createElement('canvas');
      var gl = c.getContext('webgl') || c.getContext('experimental-webgl');
      if (!gl) return true;
      var ext = gl.getExtension('WEBGL_debug_renderer_info');
      var name = ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
      var lose = gl.getExtension('WEBGL_lose_context');
      if (lose) lose.loseContext();
      return /swiftshader|basic render|llvmpipe|softpipe|software/i.test(String(name || ''));
    } catch (err) {
      return false;
    }
  }
  var lowEffects = !!(global.document && detectLowEffects());
  if (lowEffects) global.document.documentElement.classList.add('sf-lowfx');

  var api = {
    version: VERSION,
    /** 소프트웨어 렌더링이라 무거운 효과를 줄였는지 */
    lowEffects: lowEffects,
    init: init,
    buildSteps: buildSteps,
    resolvePreset: resolvePreset,
    transitionKeyframes: transitionKeyframes,
    playSound: playSound,
    /** 넘치는 텍스트(data-autofit="shrink")를 상자에 맞게 줄인다 */
    fitText: fitText,
    presets: { entrances: ENTRANCES, emphases: EMPHASES }
  };
  global.SlideFlow = api;

  /* ── 삽입 탭: 미디어 재생 / 자동 날짜 ───────────────────────────
   * 슬라이드가 바뀌면 다른 슬라이드의 비디오·오디오를 멈추고,
   * 현재 슬라이드의 data-sf-autoplay 미디어를 처음부터 재생한다. */
  function syncMedia(e) {
    var root = e.target;
    if (!root || !root.querySelectorAll || !e.detail) return;
    // detail.index 는 숨긴 슬라이드를 뺀 번호라 전체 목록과 다르다. 현재 표시(sf-current)로 찾는다.
    toArray(root.querySelectorAll('.sf-slide')).forEach(function (slide) {
      var current = slide.classList.contains('sf-current');
      toArray(slide.querySelectorAll('video, audio')).forEach(function (m) {
        if (!current) {
          if (!m.paused) m.pause();
        } else if (m.hasAttribute('data-sf-autoplay') && m.paused) {
          try { m.currentTime = 0; } catch (err) { /* 메타데이터 전 */ }
          var p = m.play();
          if (p && p.catch) p.catch(function () { /* 자동 재생 차단 */ });
        }
      });
    });
  }
  function fillAutoDates() {
    var text = new Date().toLocaleDateString(global.document.documentElement.lang || undefined);
    toArray(global.document.querySelectorAll('[data-sf-date="auto"]')).forEach(function (el) {
      el.textContent = text;
    });
  }
  if (global.document) {
    global.document.addEventListener('sf:slidechange', syncMedia);
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', fillAutoDates);
    else fillAutoDates();
  }

  // data-manual 이 없는 .sf-deck 은 자동 초기화 (에디터 미리보기는 manual로 두고 직접 init)
  function autoInit() {
    toArray(global.document.querySelectorAll('.sf-deck:not([data-manual])')).forEach(function (el) {
      init(el);
    });
  }
  if (global.document) {
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', autoInit);
    else autoInit();
  }
})(typeof window !== 'undefined' ? window : this);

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
 *
 * 계약 확장 (v0.0.4, data-anims 항목, 모두 생략 가능):
 *   repeat: n                반복 횟수          until: "click"|"end"   다음 클릭까지·슬라이드 끝까지 반복
 *   rewind: true             끝나면 처음 상태로 after: "hide"|"hide-click"|"dim" (+ dim: 색)
 *   trig: "요소 id"           그 요소를 누를 때 따로 재생 (클릭 순서에서 빠짐)
 *   seq: "word"|"letter"     단어·글자 단위 (stagger: 재생 시간 대비 간격, 기본 0.1)
 *   추가 프리셋: appear, wipe-in-*, split-in, wheel-in, grow-turn-in, swivel-in, bounce-in, float-in, rise-up
 *   (와 짝인 끝내기), teeter, color-pulse, bold-flash, darken, lighten, desaturate, grow-shrink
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
    // 닦아내기: 방향 쪽 가장자리부터 드러남 (wipe-in-up = 아래에서 위로)
    wipe: function (el, dir) {
      var from = { up: 'inset(100% 0 0 0)', down: 'inset(0 0 100% 0)', left: 'inset(0 0 0 100%)', right: 'inset(0 100% 0 0)' };
      return {
        keyframes: [{ clipPath: from[dir || 'up'] || from.up }, { clipPath: 'inset(0 0 0 0)' }],
        duration: 600,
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

  // 방향 접미사(-left/-right/-up/-down)를 받는 등장 계열
  var DIRECTIONAL = { slide: true, wipe: true };

  // 이름 그대로 쓰는 추가 등장 효과. 같은 효과의 끝내기는 EXIT_OF 로 거꾸로 재생한다.
  var MORE_ENTRANCES = {
    appear: function () {
      return { keyframes: [{ opacity: 0 }, { opacity: 1 }], duration: 1, easing: 'steps(1, end)' };
    },
    'split-in': function () {
      return { keyframes: [{ clipPath: 'inset(0 50% 0 50%)' }, { clipPath: 'inset(0 0% 0 0%)' }], duration: 600, easing: 'ease-out' };
    },
    'wheel-in': function () {
      return {
        keyframes: [{ opacity: 0, transform: 'rotate(-360deg) scale(.2)' }, { opacity: 1, transform: 'none' }],
        duration: 900,
        easing: 'cubic-bezier(.2,.8,.2,1)'
      };
    },
    'grow-turn-in': function () {
      return {
        keyframes: [{ opacity: 0, transform: 'rotate(-90deg) scale(0)' }, { opacity: 1, transform: 'none' }],
        duration: 700,
        easing: 'cubic-bezier(.2,.8,.2,1)'
      };
    },
    'swivel-in': function () {
      return {
        keyframes: [
          { opacity: 0, transform: 'perspective(1200px) rotateY(90deg)' },
          { opacity: 1, transform: 'perspective(1200px) rotateY(-25deg)', offset: 0.5 },
          { transform: 'perspective(1200px) rotateY(12deg)', offset: 0.75 },
          { opacity: 1, transform: 'perspective(1200px) rotateY(0deg)' }
        ],
        duration: 1000,
        easing: 'ease-out'
      };
    },
    'bounce-in': function (el) {
      var d = num(el.getAttribute('data-anim-distance'), 160);
      return {
        keyframes: [
          { opacity: 0, transform: 'translateY(' + -d + 'px)' },
          { opacity: 1, transform: 'translateY(0)', offset: 0.45 },
          { transform: 'translateY(' + -d * 0.3 + 'px)', offset: 0.65 },
          { transform: 'translateY(0)', offset: 0.8 },
          { transform: 'translateY(' + -d * 0.08 + 'px)', offset: 0.9 },
          { opacity: 1, transform: 'none' }
        ],
        duration: 1000,
        easing: 'ease-out'
      };
    },
    'float-in': function () {
      return { keyframes: [{ opacity: 0, transform: 'translateY(40px)' }, { opacity: 1, transform: 'none' }], duration: 800, easing: 'ease-out' };
    },
    'rise-up': function () {
      return {
        keyframes: [
          { opacity: 0, transform: 'translateY(90px)' },
          { opacity: 1, transform: 'translateY(-10px)', offset: 0.75 },
          { opacity: 1, transform: 'none' }
        ],
        duration: 900,
        easing: 'ease-out'
      };
    }
  };
  var EXIT_OF = {
    disappear: 'appear', 'split-out': 'split-in', 'wheel-out': 'wheel-in', 'shrink-turn-out': 'grow-turn-in',
    'swivel-out': 'swivel-in', 'bounce-out': 'bounce-in', 'float-out': 'float-in', 'sink-down': 'rise-up'
  };

  /** 필터 강조 (어둡게·밝게·흑백): 끝 상태 유지 */
  function filterHold(f) {
    return function (el) {
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () {
          var cur = getComputedStyle(el).filter;
          var base = cur && cur !== 'none' ? cur + ' ' : '';
          return [{ el: el, keyframes: [{ filter: base || 'none' }, { filter: base + f }] }];
        }
      };
    };
  }

  var EMPHASES = {
    teeter: function () {
      return {
        keyframes: [
          { transform: 'none' },
          { transform: 'rotate(-6deg)', offset: 0.2 },
          { transform: 'rotate(6deg)', offset: 0.4 },
          { transform: 'rotate(-4deg)', offset: 0.6 },
          { transform: 'rotate(3deg)', offset: 0.8 },
          { transform: 'none' }
        ],
        duration: 1000,
        easing: 'ease-in-out'
      };
    },
    'color-pulse': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        parts: function () {
          return fillColorParts(el, c).map(function (pt) {
            return { el: pt.el, keyframes: [pt.keyframes[0], pt.keyframes[1], pt.keyframes[0]] };
          });
        }
      };
    },
    'bold-flash': function (el) {
      return {
        keyframes: [],
        duration: 800,
        easing: 'linear',
        parts: function () {
          return textBlocks(el).map(function (b) {
            var w = getComputedStyle(b).fontWeight;
            return { el: b, keyframes: [{ fontWeight: w }, { fontWeight: '800', offset: 0.15 }, { fontWeight: '800', offset: 0.85 }, { fontWeight: w }] };
          });
        }
      };
    },
    darken: filterHold('brightness(.55)'),
    lighten: filterHold('brightness(1.45)'),
    desaturate: filterHold('grayscale(1)'),
    'grow-shrink': function (el, en) {
      var k = Math.max(0.05, Math.min(4, num(en && en.amount, 1.5)));
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () {
          var t = getComputedStyle(el).transform;
          var b = t && t !== 'none' ? t + ' ' : '';
          return [{ el: el, keyframes: [{ transform: b || 'none' }, { transform: b + 'scale(' + k + ')' }] }];
        }
      };
    },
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
    },
    wave: function () {
      return {
        keyframes: [
          { transform: 'none' },
          { transform: 'translateY(-12px) skewX(-8deg)', offset: 0.2 },
          { transform: 'translateY(9px) skewX(6deg)', offset: 0.45 },
          { transform: 'translateY(-5px) skewX(-3deg)', offset: 0.7 },
          { transform: 'none' }
        ],
        duration: 1000,
        easing: 'ease-in-out'
      };
    },
    /* 아래 강조는 끝 상태를 슬라이드가 끝날 때까지 유지한다(hold). parts(el) 은 재생 직전에
     * [{ el, keyframes }] 를 만든다 (현재 색·투명도에서 시작해야 해서). */
    'fill-color': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return { keyframes: [], duration: 800, easing: 'ease-in-out', hold: true, parts: function () { return fillColorParts(el, c); } };
    },
    'font-color': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return { keyframes: [], duration: 800, easing: 'ease-in-out', hold: true, parts: function () { return fontColorParts(el, c); } };
    },
    transparency: function (el, en) {
      var amount = Math.max(0, Math.min(1, num(en && en.amount, 0.5)));
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () {
          var o = num(getComputedStyle(el).opacity, 1);
          return [{ el: el, keyframes: [{ opacity: o }, { opacity: o * (1 - amount) }] }];
        }
      };
    },
    underline: function (el) {
      return {
        keyframes: [],
        duration: 600,
        easing: 'ease-out',
        hold: true,
        parts: function () {
          return textBlocks(el).map(function (b) {
            var c = getComputedStyle(b).color;
            return {
              el: b,
              keyframes: [
                { textDecorationLine: 'underline', textDecorationColor: 'transparent' },
                { textDecorationLine: 'underline', textDecorationColor: c }
              ]
            };
          });
        }
      };
    },
    'line-color': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return { keyframes: [], duration: 800, easing: 'ease-in-out', hold: true, parts: function () { return lineColorParts(el, c); } };
    },
    'object-color': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () { return fillColorParts(el, c).concat(lineColorParts(el, c)); }
      };
    },
    'complementary-color': function (el) {
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () { return complementaryColorParts(el); }
      };
    },
    'brush-color': function (el, en) {
      var c = safeColor(en && en.color) || DEFAULT_EMPHASIS_COLOR;
      return {
        keyframes: [],
        duration: 800,
        easing: 'ease-in-out',
        hold: true,
        parts: function () {
          var parts = fontColorParts(el, c);
          var cs = getComputedStyle(el);
          if (cs.backgroundColor && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(cs.backgroundColor)) {
            parts = parts.concat(fillColorParts(el, c));
          }
          return parts;
        }
      };
    },
    'bold-reveal': function (el) {
      return {
        keyframes: [],
        duration: 600,
        easing: 'ease-out',
        hold: true,
        parts: function () {
          return textBlocks(el).map(function (b) {
            return { el: b, keyframes: [{ fontWeight: getComputedStyle(b).fontWeight || '400' }, { fontWeight: '800' }] };
          });
        }
      };
    }
  };

  var DEFAULT_EMPHASIS_COLOR = '#e53935';

  function complementaryColor(str) {
    var m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)/.exec(str || '');
    if (!m) return DEFAULT_EMPHASIS_COLOR;
    return 'rgb(' + (255 - Math.round(Number(m[1]))) + ', ' + (255 - Math.round(Number(m[2]))) + ', ' + (255 - Math.round(Number(m[3]))) + ')';
  }

  function lineColorParts(el, c) {
    var parts = [];
    toArray(el.querySelectorAll('svg *')).forEach(function (n) {
      var st = n.getAttribute('stroke');
      if (n.tagName.toLowerCase() !== 'svg' && st && st !== 'none') {
        parts.push({ el: n, keyframes: [{ stroke: getComputedStyle(n).stroke }, { stroke: c }] });
      }
    });
    var cs = getComputedStyle(el);
    if (parseFloat(cs.borderWidth) > 0) {
      parts.push({ el: el, keyframes: [{ borderColor: cs.borderColor }, { borderColor: c }] });
    }
    return parts.length ? parts : fontColorParts(el, c);
  }

  function complementaryColorParts(el) {
    var parts = [];
    toArray(el.querySelectorAll('svg *')).forEach(function (n) {
      if (n.tagName.toLowerCase() === 'svg') return;
      var cs = getComputedStyle(n);
      var f = n.getAttribute('fill');
      if (f && f !== 'none' && !/^(defs|stop|pattern|lineargradient|radialgradient)$/i.test(n.tagName)) {
        parts.push({ el: n, keyframes: [{ fill: cs.fill }, { fill: complementaryColor(cs.fill) }] });
      }
      var st = n.getAttribute('stroke');
      if (st && st !== 'none') {
        parts.push({ el: n, keyframes: [{ stroke: cs.stroke }, { stroke: complementaryColor(cs.stroke) }] });
      }
    });
    var ecs = getComputedStyle(el);
    var bg = ecs.backgroundColor;
    if (bg && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(bg)) {
      parts.push({ el: el, keyframes: [{ backgroundColor: bg }, { backgroundColor: complementaryColor(bg) }] });
    }
    if (!parts.length) {
      textBlocks(el).forEach(function (b) {
        var cur = getComputedStyle(b).color;
        parts.push({ el: b, keyframes: [{ color: cur }, { color: complementaryColor(cur) }] });
      });
    }
    return parts;
  }

  /** 색 문자열을 CSS 가 받는 것만 통과 (손으로 쓴 HTML 도 받으므로 다시 확인) */
  function safeColor(c) {
    if (typeof c !== 'string' || !c || c.length > 64 || /[;{}<>"\\]/.test(c)) return null;
    if (global.CSS && global.CSS.supports) return global.CSS.supports('color', c) ? c : null;
    return /^(#[0-9a-f]{3,8}|(rgb|hsl)a?\([\d\s.,%\/-]+\)|[a-z]+)$/i.test(c) ? c : null;
  }

  /** 텍스트 상자의 단락 블록 (p, h1~h3, li). 텍스트가 아니면 요소 자신 */
  function textBlocks(el) {
    var body = el.classList && el.classList.contains('sf-el') ? el.querySelector('.sf-text-body') : null;
    if (!body) return [el];
    var list = toArray(body.querySelectorAll('p, h1, h2, h3, li'));
    return list.length ? list : [body];
  }

  /** 글꼴 색: 텍스트 본문과 그 안에서 색을 따로 가진 글자들 */
  function fontColorParts(el, c) {
    var body = el.querySelector && el.querySelector('.sf-text-body');
    var nodes = body ? [body].concat(toArray(body.querySelectorAll('*'))) : [el];
    if (!body && !el.classList.contains('sf-el')) nodes = [el].concat(toArray(el.querySelectorAll('*'))); // 단락
    return nodes.map(function (n) {
      return { el: n, keyframes: [{ color: getComputedStyle(n).color }, { color: c }] };
    });
  }

  /** 채우기 색: SVG 도형의 칠(없으면 선), 아니면 상자 배경. 채우기 없는 텍스트는 글꼴 색 */
  function fillColorParts(el, c) {
    var parts = [];
    var svgs = toArray(el.querySelectorAll('svg *'));
    var filled = svgs.filter(function (n) {
      var f = n.getAttribute('fill');
      return n.tagName.toLowerCase() !== 'svg' && f && f !== 'none' && !/^(defs|stop|pattern|lineargradient|radialgradient)$/i.test(n.tagName);
    });
    if (!filled.length) {
      filled = svgs.filter(function (n) {
        var st = n.getAttribute('stroke');
        return st && st !== 'none';
      });
      filled.forEach(function (n) {
        parts.push({ el: n, keyframes: [{ stroke: getComputedStyle(n).stroke }, { stroke: c }] });
      });
    } else {
      filled.forEach(function (n) {
        parts.push({ el: n, keyframes: [{ fill: getComputedStyle(n).fill }, { fill: c }] });
      });
    }
    var cs = getComputedStyle(el);
    var hasBg = cs.backgroundImage && cs.backgroundImage !== 'none';
    var bg = cs.backgroundColor;
    if (hasBg) {
      // 그라데이션은 색으로 부드럽게 바뀌지 않으므로 가운데에서 바꾼다
      parts.push({ el: el, keyframes: [{ backgroundImage: cs.backgroundImage, backgroundColor: bg }, { backgroundImage: 'none', backgroundColor: c }] });
    } else if (bg && !/^(transparent|rgba\(0, 0, 0, 0\))$/.test(bg)) {
      parts.push({ el: el, keyframes: [{ backgroundColor: bg }, { backgroundColor: c }] });
    }
    if (!parts.length) return fontColorParts(el, c);
    return parts;
  }

  /**
   * 프리셋 이름 → { kind, keyframes, duration, easing }
   * fade-in, zoom-in, blur-in, slide-in-<dir>, typewriter / *-out / pulse, shake, glow
   */
  function resolvePreset(name, el, en) {
    name = name || '';
    if (ENTRANCES[name]) return assign(ENTRANCES[name](el), { kind: 'entrance' });
    if (MORE_ENTRANCES[name]) return assign(MORE_ENTRANCES[name](el), { kind: 'entrance' });
    if (EXIT_OF[name]) {
      var ex = MORE_ENTRANCES[EXIT_OF[name]](el);
      ex.keyframes = ex.keyframes.slice().reverse().map(function (k, i, arr) {
        var c = assign({}, k);
        if (typeof k.offset === 'number') c.offset = 1 - k.offset;
        return c;
      });
      ex.easing = ex.easing === 'ease-out' ? 'ease-in' : ex.easing === 'steps(1, end)' ? 'steps(1, start)' : ex.easing;
      return assign(ex, { kind: 'exit' });
    }
    var m = /^([a-z]+)-(in|out)(?:-(left|right|up|down))?$/.exec(name);
    if (m && ENTRANCES[m[1]] && !!DIRECTIONAL[m[1]] === !!m[3]) {
      var def = ENTRANCES[m[1]](el, m[3]);
      if (m[2] === 'out') {
        def.keyframes = def.keyframes.slice().reverse();
        def.easing = def.easing === 'ease-out' ? 'ease-in' : def.easing;
        return assign(def, { kind: 'exit' });
      }
      return assign(def, { kind: 'entrance' });
    }
    if (EMPHASES[name]) return assign(EMPHASES[name](el, en), { kind: 'emphasis' });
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
          var base = {
            el: el, host: el, i: i, j: j, k: 0, order: num(a.order, Infinity), name: a.preset, trigger: a.trigger,
            delay: a.delay, duration: a.duration, easing: a.easing, to: a.to, color: a.color, amount: a.amount,
            repeat: a.repeat, until: a.until, rewind: !!a.rewind, after: a.after, dim: a.dim,
            trig: typeof a.trig === 'string' && a.trig ? a.trig : null,
            sound: a.sound || null, rev: !!a.rev,
            bm: a.bm && typeof a.bm === 'object' ? a.bm : null
          };
          // 단어·글자 단위: 한 번의 재생 안에서 조각이 stagger 간격으로 차례로 (첫 조각만 원래 트리거)
          var bits = a.seq === 'word' || a.seq === 'letter' ? splitText(el, a.seq) : [];
          if (bits.length) {
            if (base.rev) bits = bits.slice().reverse();
            var gap = num(a.duration, 500) * Math.max(0, Math.min(1, num(a.stagger, 0.1)));
            bits.forEach(function (b, k) {
              var en = assign({}, base);
              en.el = b;
              en.k = k;
              if (k > 0) {
                en.trigger = 'with-previous';
                en.delay = gap;
              }
              entries.push(en);
            });
            return;
          }
          var paras = a.seq === 'paragraph' ? paragraphs(el) : [];
          if (!paras.length) return entries.push(base);
          if (base.rev) paras = paras.slice().reverse();
          // 단락별로: 첫 단락은 원래 트리거, 다음 단락은 클릭이면 클릭마다, 아니면 앞 단락 다음에
          paras.forEach(function (p, k) {
            var en = assign({}, base);
            en.el = p;
            en.k = k;
            if (k > 0) {
              en.trigger = (a.trigger || 'on-click') === 'on-click' ? 'on-click' : 'after-previous';
              en.delay = 0;
            }
            entries.push(en);
          });
        });
      } else if (el.hasAttribute('data-anim')) {
        entries.push({
          el: el, host: el, i: i, j: 0, k: 0,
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
      return a.order !== b.order ? a.order - b.order : a.i !== b.i ? a.i - b.i : a.j !== b.j ? a.j - b.j : a.k - b.k;
    });
  }

  /**
   * 단어·글자 단위 애니메이션: 텍스트 상자 글자를 inline-block 조각(span.sf-split)으로 한 번 감싼다.
   * 이미 감쌌으면 그 조각을 그대로 쓴다. 공백은 감싸지 않는다.
   */
  function splitText(el, unit) {
    var body = el.querySelector('.sf-text-body');
    if (!body) return [];
    if (!body.hasAttribute('data-sf-split')) {
      body.setAttribute('data-sf-split', unit);
      var walker = global.document.createTreeWalker(body, 4, null);
      var texts = [];
      while (walker.nextNode()) texts.push(walker.currentNode);
      texts.forEach(function (t) {
        var parts = unit === 'letter' ? Array.from(t.nodeValue) : t.nodeValue.split(/(\s+)/);
        var frag = global.document.createDocumentFragment();
        parts.forEach(function (part) {
          if (!part) return;
          if (/^\s+$/.test(part)) return frag.appendChild(global.document.createTextNode(part));
          var sp = global.document.createElement('span');
          sp.className = 'sf-split';
          sp.textContent = part;
          frag.appendChild(sp);
        });
        t.parentNode.replaceChild(frag, t);
      });
    }
    return toArray(body.querySelectorAll('.sf-split'));
  }

  /** 단락별 애니메이션 대상: 텍스트 상자의 p·h1~h3·li 중 글자가 있는 것 (안쪽 목록 글자는 빼고 센다) */
  function paragraphs(el) {
    var body = el.querySelector('.sf-text-body');
    if (!body) return [];
    return toArray(body.querySelectorAll('p, h1, h2, h3, li')).filter(function (n) {
      return ownText(n).trim() !== '';
    });
  }
  function ownText(n) {
    var t = '';
    toArray(n.childNodes).forEach(function (c) {
      if (c.nodeType === 3) t += c.nodeValue;
      else if (c.nodeType === 1 && !/^(UL|OL)$/.test(c.tagName)) t += ownText(c);
    });
    return t;
  }

  /**
   * 슬라이드의 클릭 단계 및 책갈피 트리거 목록.
   * steps.triggers = { 요소 id: 단계 } 는 그 요소를 누를 때 따로 재생되는 트리거 애니메이션이다.
   */
  function buildSlideAnim(slide) {
    var steps = [];
    var triggers = {};
    var bmTriggers = [];
    var cur = null;
    var prevStart = 0;
    var prevEnd = 0;
    var tcur = {}; // 트리거별 { step, s, e }

    var moved = []; // move-to: 요소별 마지막 도착 상태 [{ el, st }]

    animEntries(slide).forEach(function (en) {
      var el = en.el;
      var name = en.name;
      if (!name || name === 'none') return;
      var def = name === 'move-to' ? moveDef(el, en.to, moved) : resolvePreset(name, el, en);
      if (!def) {
        warn('알 수 없는 애니메이션 프리셋: ' + name, el);
        return;
      }
      var duration = num(en.duration, def.duration);
      var delay = num(en.delay, 0);
      var iterations = num((en.host || el).getAttribute('data-anim-iterations'), 1);
      if (en.until === 'click' || en.until === 'end') iterations = Infinity;
      else if (num(en.repeat, 0) > 1) iterations = Math.min(1000, num(en.repeat, 1));
      if (en.bm && en.bm.m && en.bm.b) {
        bmTriggers.push({
          el: el,
          def: def,
          start: delay,
          duration: duration,
          iterations: iterations,
          easing: en.easing || def.easing,
          until: iterations === Infinity ? (en.until === 'click' ? 'click' : 'end') : null,
          rewind: en.rewind,
          after: en.after,
          dim: en.dim,
          sound: en.sound || null,
          bm: en.bm
        });
        return;
      }
      var trigger = en.trigger || 'on-click';
      var item = {
        el: el,
        def: def,
        duration: duration,
        iterations: iterations,
        easing: en.easing || def.easing,
        until: iterations === Infinity ? (en.until === 'click' ? 'click' : 'end') : null,
        rewind: en.rewind,
        after: en.after,
        dim: en.dim,
        sound: en.sound || null
      };
      var len = duration * (iterations === Infinity ? 1 : iterations);
      if (en.trig) {
        // 트리거 순서 안에서는 클릭할 때도 앞 효과 다음에 이어 붙인다
        var t = tcur[en.trig] || (tcur[en.trig] = { step: { items: [], auto: false }, s: 0, e: 0 });
        if (!t.step.items.length) triggers[en.trig] = t.step;
        var tb = trigger === 'with-previous' ? t.s : t.e;
        item.start = tb + delay;
        t.step.items.push(item);
        t.s = item.start;
        t.e = item.start + len;
        return;
      }
      if (trigger === 'on-click' || !cur) {
        cur = { items: [], auto: trigger !== 'on-click' };
        steps.push(cur);
        prevStart = 0;
        prevEnd = 0;
      }
      var base = trigger === 'after-previous' ? prevEnd : trigger === 'with-previous' ? prevStart : 0;
      item.start = base + delay;
      cur.items.push(item);
      prevStart = item.start;
      prevEnd = item.start + len;
    });
    steps.triggers = triggers;
    return { steps: steps, bmTriggers: bmTriggers };
  }

  function buildSteps(slide) {
    return buildSlideAnim(slide).steps;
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
      case 'split': // 나누기: 가운데에서 갈라지며 드러남 (좌우 방향이면 세로로 갈라짐)
        return {
          inKf: [{ clipPath: x !== 0 ? 'inset(0 50% 0 50%)' : 'inset(50% 0 50% 0)' }, { clipPath: 'inset(0 0% 0 0%)' }],
          outKf: null
        };
      case 'flash': // 깜박이기: 흰 빛으로 번쩍
        return {
          inKf: [
            { opacity: 0, filter: 'brightness(4)' },
            { opacity: 1, filter: 'brightness(4)', offset: 0.35 },
            { opacity: 1, filter: 'brightness(1)' }
          ],
          outKf: [{ filter: 'brightness(1)' }, { filter: 'brightness(4)', offset: 0.35 }, { filter: 'brightness(4)' }]
        };
      case 'random-bars': // 실선 무늬: 가는 막대가 무작위 순서로 채워짐
        return { inKf: randomBars(x !== 0), outKf: null };
      case 'shape': // 도형: 가운데에서 원이 커짐
        return { inKf: [{ clipPath: 'circle(0% at 50% 50%)' }, { clipPath: 'circle(72% at 50% 50%)' }], outKf: null };
      case 'gallery': { // 갤러리: 작아져 비스듬히 밀려나고 다음 액자가 들어옴
        var g = function (k, deg) {
          return P + 'translate(' + 110 * x * k + '%,' + 110 * y * k + '%) rotateY(' + deg * x + 'deg) rotateX(' + -deg * y + 'deg) scale(.72)';
        };
        return {
          inKf: [{ transform: g(1, -30) }, { transform: g(0, 0), offset: 0.7 }, { transform: 'none' }],
          outKf: [{ transform: 'none' }, { transform: g(0, 0), offset: 0.3 }, { transform: g(-1, 30) }]
        };
      }
      case 'doors': // 문: 이전 슬라이드가 두 짝으로 열린다
        return { inKf: [{ transform: 'scale(.9)' }, { transform: 'none' }], outKf: null, fromOnTop: true, custom: doorsCustom(x !== 0) };
      case 'pan':
      case 'ferris':
      case 'conveyor':
      case 'rotate':
      case 'window':
      case 'orbit':
      case 'fly-through':
        return { inKf: null, outKf: null, fromOnTop: true, custom: dynamicCustom(kind, x, y) };
      default: // fade (알 수 없는 값도 fade로)
        return { inKf: [{ opacity: 0 }, { opacity: 1 }], outKf: null };
    }
  }

  /* 실선 무늬: 막대 N 개를 무작위 순서로 K 번에 나눠 채운다. 막대는 다각형 하나에 이어 붙이고
   * (막대 사이는 가장자리를 따라가 넓이 0), 아직 안 보이는 막대는 두께 0 으로 둔다. */
  function randomBars(vertical) {
    var N = 24;
    var K = 8;
    var order = [];
    for (var i = 0; i < N; i++) order.push(i);
    for (var j = N - 1; j > 0; j--) {
      var r = Math.floor(Math.random() * (j + 1));
      var t = order[j];
      order[j] = order[r];
      order[r] = t;
    }
    var revealAt = [];
    order.forEach(function (bar, n) { revealAt[bar] = Math.floor((n * K) / N) + 1; });
    var frames = [];
    for (var k = 0; k <= K; k++) {
      var pts = [];
      for (var b = 0; b < N; b++) {
        var a0 = (b * 100) / N;
        var a1 = revealAt[b] <= k ? ((b + 1) * 100) / N : a0;
        if (vertical) pts.push(a0 + '% 0%', a0 + '% 100%', a1 + '% 100%', a1 + '% 0%');
        else pts.push('0% ' + a0 + '%', '100% ' + a0 + '%', '100% ' + a1 + '%', '0% ' + a1 + '%');
      }
      frames.push({ clipPath: 'polygon(' + pts.join(',') + ')', offset: k / K });
    }
    return frames;
  }

  /* 문: 떠나는 슬라이드를 복제해 왼쪽·오른쪽(또는 위·아래) 짝으로 자르고 바깥 경첩으로 연다. */
  function doorsCustom(vertical) {
    return function (from, to, timing) {
      var stage = from.parentNode;
      var clone = from.cloneNode(true);
      clone.removeAttribute('data-slide-id');
      clone.setAttribute('aria-hidden', 'true');
      clone.classList.remove('sf-current');
      clone.classList.add('sf-leaving');
      clone.style.zIndex = '2';
      stage.insertBefore(clone, from.nextSibling);
      var oldPersp = stage.style.perspective;
      stage.style.perspective = '2400px';
      var halves = vertical
        ? [[from, 'inset(0 50% 0 0)', '0% 50%', 'rotateY(80deg)'], [clone, 'inset(0 0 0 50%)', '100% 50%', 'rotateY(-80deg)']]
        : [[from, 'inset(0 0 50% 0)', '50% 0%', 'rotateX(-80deg)'], [clone, 'inset(50% 0 0 0)', '50% 100%', 'rotateX(80deg)']];
      var anims = halves.map(function (h) {
        h[0].style.clipPath = h[1];
        h[0].style.transformOrigin = h[2];
        return h[0].animate(
          [{ transform: 'none', opacity: 1 }, { transform: h[3], opacity: 1, offset: 0.8 }, { transform: h[3], opacity: 0 }],
          timing
        );
      });
      return {
        anims: anims,
        cleanup: function () {
          from.style.clipPath = '';
          from.style.transformOrigin = '';
          stage.style.perspective = oldPersp;
          if (clone.parentNode) clone.parentNode.removeChild(clone);
        }
      };
    };
  }

  /* 동적 콘텐츠: 배경(슬라이드 배경·배경 그래픽·바닥글)은 그대로 두고 요소만 움직인다.
   * 떠나는 슬라이드를 위에 두고 배경을 감춰, 같은 배경 위에서 내용만 바뀌어 보이게 한다.
   * 들어오는 요소는 대기(sf-pending) 상태를 건드리지 않게 transform 만 쓴다. */
  function contentOf(slide) {
    return toArray(slide.children).filter(function (n) {
      return n.classList.contains('sf-el') && !n.classList.contains('sf-backdrop');
    });
  }
  /** 슬라이드 좌표 (px, py) 를 축으로 inner 변형을 걸고 요소 자체 변형(회전)은 유지 */
  function pivotTf(el, px, py, inner) {
    var dx = px - (el.offsetLeft + el.offsetWidth / 2);
    var dy = py - (el.offsetTop + el.offsetHeight / 2);
    var base = el.style.transform || '';
    if (!inner || inner === 'none') return base || 'none';
    return ('translate(' + dx + 'px,' + dy + 'px) ' + inner + ' translate(' + -dx + 'px,' + -dy + 'px) ' + base).trim();
  }
  function dynamicCustom(kind, x, y) {
    return function (from, to, timing) {
      var W = to.offsetWidth || 1920;
      var H = to.offsetHeight || 1080;
      var horiz = x !== 0 || y === 0;
      var sx = horiz ? x || 1 : y;
      var P = 'perspective(2000px) ';
      // spec(dir): 'in' 이면 시작 상태, 'out' 이면 끝 상태 { px, py, inner, mid }
      var spec = {
        pan: function (d) {
          var k = d === 'in' ? 1 : -1;
          return { px: W / 2, py: H / 2, inner: 'translate(' + W * x * k + 'px,' + H * y * k + 'px)' };
        },
        conveyor: function (d) {
          var k = d === 'in' ? 1 : -1;
          return { px: W / 2, py: H / 2, inner: 'translate(' + W * x * k + 'px,' + H * y * k + 'px) scale(.8)', mid: 'scale(.8)' };
        },
        ferris: function (d) {
          var deg = Math.min(80, (W / (1.7 * H)) * 63);
          return { px: W / 2, py: H * 2.2, inner: 'rotate(' + sx * deg * (d === 'in' ? 1 : -1) + 'deg)' };
        },
        rotate: function (d) {
          var a = 90 * (d === 'in' ? 1 : -1) * sx;
          return { px: W / 2, py: H / 2, inner: P + (horiz ? 'rotateY(' + a + 'deg)' : 'rotateX(' + -a + 'deg)') };
        },
        window: function (d) {
          var edge = d === 'in' ? sx : -sx; // 들어올 때는 들어오는 쪽 경첩, 나갈 때는 반대쪽
          var a = 100 * (d === 'in' ? -1 : 1) * sx;
          return horiz
            ? { px: edge > 0 ? W : 0, py: H / 2, inner: P + 'rotateY(' + a + 'deg)' }
            : { px: W / 2, py: edge > 0 ? H : 0, inner: P + 'rotateX(' + -a + 'deg)' };
        },
        orbit: function (d) {
          var k = d === 'in' ? 1 : -1;
          return { px: W / 2, py: H / 2, inner: 'rotate(' + 70 * sx * k + 'deg) translate(' + W * 0.6 * sx * k + 'px,0) scale(.35)' };
        },
        'fly-through': function (d) {
          return { px: W / 2, py: H / 2, inner: d === 'in' ? 'scale(.3)' : 'scale(2.4)' };
        }
      }[kind];
      from.classList.add('sf-dyn-out');
      var anims = [];
      contentOf(to).forEach(function (el) {
        var st = spec('in');
        var kf = [{ transform: pivotTf(el, st.px, st.py, st.inner) }];
        if (st.mid) kf.push({ transform: pivotTf(el, st.px, st.py, st.mid), offset: 0.6 });
        kf.push({ transform: pivotTf(el, st.px, st.py, 'none') });
        anims.push(el.animate(kf, timing));
      });
      contentOf(from).forEach(function (el) {
        var st = spec('out');
        var kf = [{ transform: pivotTf(el, st.px, st.py, 'none'), opacity: 1 }];
        if (st.mid) kf.push({ transform: pivotTf(el, st.px, st.py, st.mid), offset: 0.4 });
        kf.push({ transform: pivotTf(el, st.px, st.py, st.inner), opacity: kind === 'fly-through' ? 0 : 1 });
        anims.push(el.animate(kf, timing));
      });
      // 요소가 하나도 없어도 전환 길이는 지켜지도록 빈 애니메이션을 하나 둔다
      anims.push(to.animate([], timing));
      return {
        anims: anims,
        cleanup: function () { from.classList.remove('sf-dyn-out'); }
      };
    };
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
        autoAdvance: root.getAttribute('data-auto-advance') !== 'false',
        sound: true
      },
      options || {}
    );
    var showKind = root.getAttribute('data-show-kind') || 'speaker';
    if (showKind === 'kiosk') {
      opts.loop = true;
      opts.clickToAdvance = false;
    }

    var self = this;
    var stage = root.querySelector(':scope > .sf-stage');
    if (!stage) {
      // core 출력에는 stage가 없다: 슬라이드들을 stage로 감싼다.
      stage = global.document.createElement('div');
      stage.className = 'sf-stage';
      toArray(root.querySelectorAll(':scope > .sf-slide')).forEach(function (s) { stage.appendChild(s); });
      root.insertBefore(stage, root.firstChild);
    }
    var allSlides = toArray(stage.querySelectorAll(':scope > .sf-slide'));
    var slideOrderAttr = root.getAttribute('data-slide-order');
    var slides;
    if (slideOrderAttr) {
      var byId = {};
      allSlides.forEach(function (s) {
        var sid = s.getAttribute('data-slide-id');
        if (sid) byId[sid] = s;
      });
      slides = slideOrderAttr
        .split(',')
        .map(function (id) { return byId[id.trim()]; })
        .filter(Boolean);
      if (!slides.length) slides = allSlides;
    } else {
      // 숨긴 슬라이드(data-hidden="true")는 탐색 목록에서 뺀다 (DOM 에는 남고 보이지 않음)
      slides = allSlides.filter(function (s) {
        return s.getAttribute('data-hidden') !== 'true';
      });
      if (!slides.length) slides = allSlides; // 모두 숨김이면 전부 보여 줌
    }
    var noAnim = root.getAttribute('data-no-anim') === 'true';
    var slideAnims = slides.map(function (s) {
      return noAnim ? { steps: [], bmTriggers: [] } : buildSlideAnim(s);
    });
    var steps = slideAnims.map(function (a) { return a.steps; });
    var bmTriggers = slideAnims.map(function (a) { return a.bmTriggers; });
    fitText(stage);
    if (global.document.fonts && global.document.fonts.ready) global.document.fonts.ready.then(function () { fitText(stage); });
    var index = -1;
    var stepsDone = 0;
    var running = [];       // 현재 단계의 Animation 객체
    var loops = [];         // 끝없이 반복하는 효과 { anim, until: 'click'|'end' } (클릭 넘김을 막지 않게 running 과 따로 둔다)
    var hideNext = [];      // '다음 클릭 시 숨기기' 요소
    var soundTimers = [];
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
    // 반응형 중단점 (data-breakpoints='[{"name","max","w","h"}]'): 화면 너비가 max 이하이면 스테이지 크기를 바꾼다.
    // core 가 내보내는 @media (max-width) 규칙과 같은 조건.
    var baseSize = { w: opts.width, h: opts.height };
    var breakpoints = [];
    try {
      breakpoints = JSON.parse(root.getAttribute('data-breakpoints') || '[]') || [];
    } catch (e) {
      breakpoints = [];
    }
    var activeBp = null;
    function stageSize() {
      root.style.setProperty('--sf-w', opts.width + 'px');
      root.style.setProperty('--sf-h', opts.height + 'px');
      root.style.setProperty('--sf-w-n', String(opts.width));
      root.style.setProperty('--sf-h-n', String(opts.height));
    }
    function pickBreakpoint() {
      if (!breakpoints.length || !global.matchMedia) return;
      var hit = null;
      breakpoints.forEach(function (b) {
        if (b && b.max > 0 && /^[a-z]+$/.test(b.name) && global.matchMedia('(max-width: ' + b.max + 'px)').matches && (!hit || b.max < hit.max)) hit = b;
      });
      if (hit === activeBp) return;
      if (activeBp) root.classList.remove('sf-bp-' + activeBp.name);
      activeBp = hit;
      opts.width = hit ? num(hit.w, baseSize.w) : baseSize.w;
      opts.height = hit ? num(hit.h, baseSize.h) : baseSize.h;
      if (hit) root.classList.add('sf-bp-' + hit.name);
      stageSize();
    }
    stageSize();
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
      pickBreakpoint();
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
    /** 슬라이드 i 의 클릭 단계 + 트리거 단계 (대기 상태·초기화 대상) */
    function allSteps(i) {
      var t = steps[i].triggers || {};
      return steps[i].concat(Object.keys(t).map(function (k) { return t[k]; }));
    }

    function resetSlide(i) {
      var seen = [];
      loops = [];
      hideNext = [];
      var resetItem = function (it) {
        // 요소의 첫 애니메이션이 대기 상태를 정한다 (등장이면 숨겨 둠)
        if (seen.indexOf(it.el) >= 0) return;
        seen.push(it.el);
        // 런타임이 만든 애니메이션만 취소한다 (효과 모듈·CSS 상시 모션은 그대로).
        // 색·밑줄 강조는 안쪽 글자·SVG 에도 걸리므로 하위 트리까지 본다.
        animsOf(it.el).forEach(function (a) { if (a.sfRuntime) a.cancel(); });
        it.el.classList.remove('sf-gone');
        it.el.classList.toggle('sf-pending', it.def.kind === 'entrance');
      };
      allSteps(i).forEach(function (step) {
        step.items.forEach(resetItem);
      });
      bmTriggers[i].forEach(resetItem);
    }

    function animsOf(el) {
      try {
        return el.getAnimations({ subtree: true });
      } catch (e) {
        return el.getAnimations();
      }
    }

    /** 애니메이션을 끝 상태로 즉시 보내고, 퇴장이면 sf-gone 도 동기적으로 붙인다. */
    function finishNow(a) {
      if (a.playState === 'running' || a.playState === 'paused' || a.playState === 'idle') {
        // 끝없는 반복은 finish() 가 예외를 던지므로 한 번으로 줄여 끝낸다
        if (a.effect && a.effect.getTiming().iterations === Infinity) a.effect.updateTiming({ iterations: 1 });
        a.finish();
      }
      if (a.sfDone) a.sfDone();
    }

    /** 반복 효과 멈추기 (until 이 맞는 것만) */
    function stopLoops(until) {
      loops = loops.filter(function (l) {
        if (until && l.until !== until) return true;
        finishNow(l.anim);
        return false;
      });
    }

    function stopRunning() {
      clearTimeout(autoTimer);
      if (pendingAuto) {
        var p = pendingAuto;
        pendingAuto = null;
        playStep(p, true);
      }
      clearTimeout(advanceTimer);
      soundTimers.forEach(clearTimeout);
      soundTimers = [];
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

    function playAnimItem(it, motion) {
      var el = it.el;
      el.classList.remove('sf-pending', 'sf-gone');
      var timing = {
        duration: motion ? it.duration : 0,
        delay: motion ? it.start : 0,
        iterations: motion ? it.iterations : 1,
        easing: it.easing,
        // 등장/퇴장은 끝 상태 유지, 강조는 원래 상태로 돌아감 (색·투명·밑줄은 끝 상태 유지)
        fill: it.def.kind === 'emphasis' ? (it.def.hold ? 'forwards' : 'none') : 'both'
      };
      var group = [el.animate(it.def.keyframes, timing)];
      if (it.def.parts) {
        it.def.parts().forEach(function (pt) {
          group.push(pt.el.animate(pt.keyframes, timing));
        });
      }
      var anim = group[0];
      group.forEach(function (a) { a.sfRuntime = true; });
      // 끝났을 때 처리 (되감기·퇴장·애니메이션 후). 즉시 끝낼 때는 finishNow 가 동기로 부른다.
      var settled = false;
      anim.sfDone = function () {
        if (settled) return;
        settled = true;
        if (el.getAnimations().indexOf(anim) < 0) return; // 그 사이 초기화로 취소됨
        if (it.rewind) {
          group.forEach(function (a) { a.cancel(); });
          if (it.def.kind === 'entrance') el.classList.add('sf-pending');
          return;
        }
        if (it.def.kind === 'exit' || it.after === 'hide') el.classList.add('sf-gone');
        else if (it.after === 'hide-click') hideNext.push(el);
        else if (it.after === 'dim') {
          fontColorParts(el, safeColor(it.dim) || '#9e9e9e').forEach(function (pt) {
            var d = pt.el.animate(pt.keyframes, { duration: 0, fill: 'forwards' });
            d.sfRuntime = true;
          });
        }
      };
      // finish 이벤트는 비동기다: 그 사이 reset으로 취소됐으면 sfDone 이 무시한다
      anim.addEventListener('finish', function () { anim.sfDone(); });
      if (!motion) {
        group.forEach(finishNow);
      } else if (it.iterations === Infinity) {
        group.forEach(function (a) { loops.push({ anim: a, until: it.until }); });
      } else {
        group.forEach(function (a) { running.push(a); });
      }
      if (motion && opts.sound && it.sound && it.sound !== 'none') {
        if (it.start > 0) {
          soundTimers.push(setTimeout(function () { playSound(it.sound); }, it.start));
        } else {
          playSound(it.sound);
        }
      }
    }

    function playStep(step, instant, trigger) {
      var motion = !instant && !reducedMotion();
      if (!trigger) {
        // 새 클릭 단계: '다음 클릭할 때까지' 반복을 멈추고, '다음 클릭 시 숨기기' 요소를 숨긴다
        stopLoops('click');
        hideNext.forEach(function (el) { el.classList.add('sf-gone'); });
        hideNext = [];
      }
      step.items.forEach(function (it) {
        playAnimItem(it, motion);
      });
    }

    listen(root, 'sf:mediabookmark', function (e) {
      if (index < 0 || !e.detail) return;
      var motion = !reducedMotion();
      bmTriggers[index].forEach(function (it) {
        if (it.bm && it.bm.m === e.detail.mediaId && it.bm.b === e.detail.bookmarkId) {
          playAnimItem(it, motion);
        }
      });
    });

    var hideMediaControls = root.getAttribute('data-media-controls') === 'false';
    var noNarration = root.getAttribute('data-no-narration') === 'true';
    toArray(stage.querySelectorAll('video, audio')).forEach(function (m) {
      if (hideMediaControls) m.removeAttribute('controls');
      if (noNarration && m.tagName.toLowerCase() === 'audio') {
        m.muted = true;
        m.setAttribute('data-sf-muted', 'true');
      }
      bindMediaEl(root, m);
    });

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
      // 문·동적 콘텐츠: 슬라이드 일부나 요소를 따로 움직이고, 끝나면 정리한다
      var custom = kf.custom ? kf.custom(from, to, timing) : null;
      if (custom) custom.anims.forEach(function (x) { transitionAnims.push(x); });
      // finish·cancel 이벤트는 비동기다. 그 사이 다음 전환이 시작됐으면 (정리 함수가 바뀌었으면) 무시한다.
      var done = function (finished) {
        if (transitionCleanup !== done) return;
        transitionCleanup = null;
        from.classList.remove('sf-leaving');
        from.style.zIndex = '';
        to.style.zIndex = '';
        if (custom && custom.cleanup) custom.cleanup();
        // 취소는 3D·모프 효과가 전환을 넘겨받은 경우라 떠나는 슬라이드가 아직 보인다. 되돌리지 않는다.
        if (finished && afterLeave) afterLeave();
      };
      transitionCleanup = done;
      var main = a || b || custom.anims[0];
      main.addEventListener('finish', function () { done(true); });
      main.addEventListener('cancel', function () { done(false); });
      return dur;
    }

    /* ── 확대/축소 (요약·구역·슬라이드 확대) ── */
    // 돌아올 곳: { from: 확대/축소 개체가 있는 슬라이드 id, target, end: 이 슬라이드를 마치면 돌아옴 }
    var zoomBack = null;

    function slideIndexOf(id) {
      for (var k = 0; k < slides.length; k++) if (slides[k].getAttribute('data-slide-id') === id) return k;
      return -1;
    }

    /** 개체(축소판)가 슬라이드에서 차지하는 비율 {x, y, w, h} */
    function zoomRect(z, slide) {
      var view = z.querySelector('.sf-zoom-view') || z;
      var a = view.getBoundingClientRect();
      var b = slide.getBoundingClientRect();
      if (!b.width || !b.height || !a.width || !a.height) return null;
      return { x: (a.left - b.left) / b.width, y: (a.top - b.top) / b.height, w: a.width / b.width, h: a.height / b.height };
    }

    /** 확대(out=false) 또는 축소(out=true) 전환. runTransition 과 같은 정리 방식 */
    function runZoom(from, to, z, afterLeave) {
      var r = z.rect;
      if (!from || !r || reducedMotion()) return 0;
      var pct = function (v) { return v * 100 + '%'; };
      var small = 'translate(' + pct(r.x) + ',' + pct(r.y) + ') scale(' + r.w + ',' + r.h + ')';
      var big = 'translate(' + pct(-r.x / r.w) + ',' + pct(-r.y / r.h) + ') scale(' + 1 / r.w + ',' + 1 / r.h + ')';
      var none = 'translate(0,0) scale(1,1)';
      var kf = function (a, b, oa, ob) {
        return [{ transformOrigin: '0 0', transform: a, opacity: oa }, { transformOrigin: '0 0', transform: b, opacity: ob }];
      };
      var timing = { duration: 700, easing: 'cubic-bezier(.4,0,.2,1)' };
      from.classList.add('sf-leaving');
      // 확대: 축소판이 자라 대상 슬라이드가 된다 / 축소: 슬라이드가 줄어 축소판 자리로 들어간다
      (z.out ? from : to).style.zIndex = '2';
      (z.out ? to : from).style.zIndex = '1';
      var a = to.animate(z.out ? kf(big, none, 0, 1) : kf(small, none, 1, 1), timing);
      var b = from.animate(z.out ? kf(none, small, 1, 1) : kf(none, big, 1, 0), timing);
      transitionAnims.push(a, b);
      var done = function (finished) {
        if (transitionCleanup !== done) return;
        transitionCleanup = null;
        from.classList.remove('sf-leaving');
        from.style.zIndex = '';
        to.style.zIndex = '';
        if (finished && afterLeave) afterLeave();
      };
      transitionCleanup = done;
      a.addEventListener('finish', function () { done(true); });
      a.addEventListener('cancel', function () { done(false); });
      return timing.duration;
    }

    /** 확대/축소 개체를 눌렀을 때: 대상 슬라이드로 확대해 간다 */
    function zoomInto(z) {
      var from = slides[index];
      var k = slideIndexOf(z.getAttribute('data-zoom-target'));
      if (!from || k < 0 || k === index || !from.contains(z)) return;
      var rect = zoomRect(z, from);
      zoomBack = z.hasAttribute('data-zoom-return')
        ? { from: from.getAttribute('data-slide-id'), target: z.getAttribute('data-zoom-target'), end: z.getAttribute('data-zoom-end') || z.getAttribute('data-zoom-target') }
        : null;
      self.goTo(k, { force: true, zoom: { rect: rect, out: false } });
      emit('zoom', { target: zoomBack ? zoomBack.target : z.getAttribute('data-zoom-target'), index: k });
    }

    /** 확대해 본 슬라이드(구역)를 마쳤으면 확대/축소 개체가 있던 슬라이드로 줄어들며 돌아간다 */
    function zoomReturn() {
      var r = zoomBack;
      if (!r || !slides[index] || slides[index].getAttribute('data-slide-id') !== r.end) return false;
      zoomBack = null;
      var k = slideIndexOf(r.from);
      if (k < 0) return false;
      var back = slides[k];
      var z = null;
      toArray(back.querySelectorAll('.sf-zoom[data-zoom-target]')).forEach(function (el) {
        if (!z && el.getAttribute('data-zoom-target') === r.target) z = el;
      });
      // 돌아온 슬라이드는 애니메이션이 끝난 상태로 (요약 화면 그대로)
      var rect = z ? zoomRect(z, back) : null;
      self.goTo(k, { atEnd: true, force: true, zoom: { rect: rect, out: true } });
      return true;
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
      // 확대해 본 범위를 벗어나면 돌아오기를 잊는다
      if (zoomBack && !o.zoom) {
        var zlo = slideIndexOf(zoomBack.target);
        var zhi = slideIndexOf(zoomBack.end);
        if (i < zlo || i > zhi) zoomBack = null;
      }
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

      var transDur = o.instant
        ? 0
        : o.zoom
          ? runZoom(from !== to ? from : null, to, o.zoom, resetFrom)
          : runTransition(from !== to ? from : null, to, backward, resetFrom);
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
      } else if (zoomReturn()) {
        return;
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
      stopCameoStreams(root);
      stopCode(root);
      finishTransition();
      stopRunning();
      stopLoops();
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
            if (showKind === 'kiosk') return;
            self.next(); break;
          case 'ArrowLeft': case 'ArrowUp': case 'PageUp': case 'Backspace':
            if (showKind === 'kiosk') return;
            self.prev(); break;
          case 'Home':
            if (showKind === 'kiosk') return;
            self.first(); break;
          case 'End':
            if (showKind === 'kiosk') return;
            self.last(); break;
          case 'f': case 'F':
            if (global.document.fullscreenElement) global.document.exitFullscreen();
            else if (root.requestFullscreen) root.requestFullscreen();
            break;
          default: return;
        }
        e.preventDefault();
      });
    }

    // 코드 블록 iframe 안에서 누른 넘김 키 (코드가 preventDefault 하지 않은 것만 온다)
    if (opts.keyboard) {
      listen(global, 'message', function (e) {
        var k = e.data && typeof e.data === 'object' ? e.data.sfCodeKey : null;
        if (typeof k !== 'string' || k.length > 12) return;
        var frames = root.querySelectorAll('.sf-code-frame');
        for (var i = 0; i < frames.length; i++) {
          if (frames[i].contentWindow === e.source) {
            root.dispatchEvent(new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true }));
            return;
          }
        }
      });
    }

    // 트리거: 요소를 누르면 그 요소에 걸린 애니메이션 순서를 따로 재생 (클릭 넘김보다 먼저, 캡처 단계)
    listen(root, 'click', function (e) {
      if (e.button !== 0 || index < 0 || !steps[index]) return;
      var t = steps[index].triggers || {};
      var hit = e.target && e.target.closest ? e.target.closest('[data-el-id]') : null;
      var id = hit && slides[index].contains(hit) ? hit.getAttribute('data-el-id') : null;
      if (!id || !t[id]) return;
      e.stopPropagation();
      e.preventDefault();
      playStep(t[id], false, true);
    }, true);
    steps.forEach(function (list, i) {
      Object.keys(list.triggers || {}).forEach(function (id) {
        var el = slides[i].querySelector('[data-el-id="' + id.replace(/[^\w-]/g, '') + '"]');
        if (el) el.classList.add('sf-trigger');
      });
    });

    if (opts.clickToAdvance) {
      listen(root, 'click', function (e) {
        if (e.button !== 0) return;
        if (e.target.closest('a,button,input,textarea,select,iframe,video,[contenteditable],[data-noadvance]')) return;
        if (slides[index] && slides[index].getAttribute('data-advance-click') === 'false') return;
        self.next();
      });
    }

    // 확대/축소 개체: 누르거나 Enter·Space 로 확대해 간다 (쇼 중 클릭 넘김보다 먼저)
    function zoomTarget(e) {
      var z = e.target && e.target.closest ? e.target.closest('.sf-zoom[data-zoom-target]') : null;
      return z && root.contains(z) && !z.closest('.sf-zoom-view') ? z : null;
    }
    listen(root, 'click', function (e) {
      var z = e.button === 0 ? zoomTarget(e) : null;
      if (!z) return;
      e.stopPropagation();
      zoomInto(z);
    });
    listen(root, 'keydown', function (e) {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      var z = zoomTarget(e);
      if (!z) return;
      e.preventDefault();
      e.stopPropagation();
      zoomInto(z);
    });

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
        var n = parseHash(slides);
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
    var startAt = opts.hash ? parseHash(slides) : null;
    self.goTo(startAt === null ? 0 : startAt, { instant: true });
    if (opts.debug) checkOverflow(root);
    // 발표 중 도구 (slideflow-tools.js 가 함께 실렸을 때). 덱의 data-tools="false" 나 tools:false 면 끈다.
    if (global.SlideFlowTools && opts.tools !== false && root.getAttribute('data-tools') !== 'false') {
      self.tools = global.SlideFlowTools.attach(self, root, assign({ keyboard: opts.keyboard }, opts.tools || {}));
    }
    root.__slideflow = self;
  }

  function parseHash(slides) {
    var hash = global.location ? global.location.hash : '';
    var m = /^#\/(\d+)/.exec(hash);
    if (m) return parseInt(m[1], 10) - 1;
    var s = /^#slide-([A-Za-z0-9_-]+)/.exec(hash);
    if (s && slides) {
      for (var k = 0; k < slides.length; k++) {
        if (slides[k].getAttribute('data-slide-id') === s[1]) return k;
      }
    }
    return null;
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

  /* ── 사용자 스크립트 연결 (프론트엔드 모드) ──────────────────────────
   * js/app.js 에서 SlideFlow.on('이름', function (el, info) { … }) 로 등록하면
   * 인터랙션의 "스크립트 실행" 동작이 그 함수를 부른다. 요소에서 'sf:action' 이벤트도 함께 낸다.
   * info: { name, trigger: 'click'|'hover', leave: 마우스가 떠날 때 true, event } */
  var handlers = {};
  function onAction(name, fn) {
    if (typeof fn !== 'function') return function () {};
    (handlers[name] = handlers[name] || []).push(fn);
    return function () { offAction(name, fn); };
  }
  function offAction(name, fn) {
    var list = handlers[name];
    if (!list) return;
    handlers[name] = fn ? list.filter(function (f) { return f !== fn; }) : [];
  }
  function triggerAction(name, el, info) {
    info = assign({ name: name }, info || {});
    if (el && el.dispatchEvent && typeof CustomEvent === 'function') {
      el.dispatchEvent(new CustomEvent('sf:action', { detail: info, bubbles: true }));
    }
    (handlers[name] || []).slice().forEach(function (fn) {
      try { fn(el, info); } catch (err) { if (global.console) global.console.error(err); }
    });
  }

  var api = {
    version: VERSION,
    on: onAction,
    off: offAction,
    trigger: triggerAction,
    /** 소프트웨어 렌더링이라 무거운 효과를 줄였는지 */
    lowEffects: lowEffects,
    init: init,
    buildSteps: buildSteps,
    resolvePreset: resolvePreset,
    transitionKeyframes: transitionKeyframes,
    playSound: playSound,
    /** 넘치는 텍스트(data-autofit="shrink")를 상자에 맞게 줄인다 */
    fitText: fitText,
    mediaGain: mediaGain,
    presets: { entrances: ENTRANCES, emphases: EMPHASES }
  };
  global.SlideFlow = api;

  /* ── 삽입 탭: 미디어 재생·타임라인·책갈피 / 자동 날짜 ─────────────── */
  function mediaGain(tMs, startMs, endMs, fadeInMs, fadeOutMs) {
    var gain = 1;
    if (fadeInMs > 0) gain = Math.min(gain, Math.max(0, (tMs - startMs) / fadeInMs));
    if (fadeOutMs > 0 && endMs > startMs) gain = Math.min(gain, Math.max(0, (endMs - tMs) / fadeOutMs));
    return Math.max(0, Math.min(1, gain));
  }

  function bindMediaEl(root, m) {
    var hideIdle = m.getAttribute('data-sf-hide-idle') === 'true';
    var updateHide = function () {
      if (hideIdle) m.classList.toggle('sf-media-idle', m.paused || m.ended);
    };
    updateHide();
    if (m._sfBound) return;
    m._sfBound = true;

    var trimStart = num(m.getAttribute('data-sf-trim-start'), 0) / 1000;
    var rawEnd = m.getAttribute('data-sf-trim-end');
    var trimEnd = rawEnd !== null && rawEnd !== '' ? num(rawEnd, 0) / 1000 : NaN;
    var fadeInMs = num(m.getAttribute('data-sf-fade-in'), 0);
    var fadeOutMs = num(m.getAttribute('data-sf-fade-out'), 0);
    var baseVol = Math.max(0, Math.min(1, num(m.getAttribute('data-sf-volume'), 1)));
    var rewind = m.getAttribute('data-sf-rewind') === 'true';
    var bookmarks = [];
    try {
      var rawBm = m.getAttribute('data-sf-bookmarks');
      if (rawBm) bookmarks = JSON.parse(rawBm) || [];
    } catch (err) {
      bookmarks = [];
    }
    m._sfFiredBm = {};

    var applyVol = function () {
      var tMs = (m.currentTime || 0) * 1000;
      var endMs = isFinite(trimEnd) && trimEnd > 0 ? trimEnd * 1000 : (isFinite(m.duration) ? m.duration * 1000 : 0);
      m.volume = Math.max(0, Math.min(1, baseVol * mediaGain(tMs, trimStart * 1000, endMs, fadeInMs, fadeOutMs)));
    };
    var seekStart = function () {
      if (trimStart > 0 && (m.currentTime || 0) < trimStart) {
        try { m.currentTime = trimStart; } catch (err) {}
      }
    };
    m.addEventListener('loadedmetadata', function () {
      seekStart();
      applyVol();
    });
    m.addEventListener('play', function () {
      m._sfFiredBm = {};
      seekStart();
      applyVol();
      updateHide();
    });
    m.addEventListener('pause', updateHide);
    m.addEventListener('ended', function () {
      if (rewind) {
        try { m.currentTime = trimStart; } catch (err) {}
      }
      m._sfFiredBm = {};
      updateHide();
    });
    m.addEventListener('timeupdate', function () {
      applyVol();
      var nowMs = (m.currentTime || 0) * 1000;
      var hostEl = m.closest('.sf-el');
      var mediaId = hostEl ? hostEl.getAttribute('data-el-id') : '';
      bookmarks.forEach(function (bm) {
        if (!bm || !bm.id || m._sfFiredBm[bm.id] || nowMs < num(bm.t, 0)) return;
        m._sfFiredBm[bm.id] = true;
        if (typeof CustomEvent === 'function') {
          (hostEl || root).dispatchEvent(
            new CustomEvent('sf:mediabookmark', {
              detail: { mediaId: mediaId, bookmarkId: bm.id, timeMs: bm.t },
              bubbles: true
            })
          );
        }
      });
      if (isFinite(trimEnd) && trimEnd > 0 && m.currentTime >= trimEnd) {
        if (m.loop) {
          m._sfFiredBm = {};
          try { m.currentTime = trimStart; } catch (err) {}
          var p = m.play();
          if (p && p.catch) p.catch(function () {});
        } else {
          m.pause();
          if (rewind) {
            try { m.currentTime = trimStart; } catch (err) {}
          }
        }
      }
    });
  }

  function syncMedia(e) {
    var root = e.target;
    if (!root || !root.querySelectorAll || !e.detail) return;
    // detail.index 는 숨긴 슬라이드를 뺀 번호라 전체 목록과 다르다. 현재 표시(sf-current)로 찾는다.
    toArray(root.querySelectorAll('.sf-slide')).forEach(function (slide) {
      var current = slide.classList.contains('sf-current');
      toArray(slide.querySelectorAll('video, audio')).forEach(function (m) {
        bindMediaEl(root, m);
        if (!current) {
          if (m.getAttribute('data-sf-across') !== 'true' && !m.paused) m.pause();
        } else if (m.hasAttribute('data-sf-autoplay') && m.paused) {
          var trimStart = num(m.getAttribute('data-sf-trim-start'), 0) / 1000;
          try { m.currentTime = trimStart; } catch (err) { /* 메타데이터 전 */ }
          var p = m.play();
          if (p && p.catch) p.catch(function () { /* 자동 재생 차단 */ });
        }
      });
    });
  }
  /* ── 코드 블록 (Content::Code): 보이는 슬라이드에서만 iframe 으로 실행, 떠나면 없앤다 ── */
  // sandbox 에 allow-same-origin 이 없어 코드는 불투명 출처에서 돈다 (덱·부모 창에 손댈 수 없음).
  // 앱은 웹뷰 CSP 가 srcdoc 스크립트를 막으므로 window.SlideFlowCodeUrl(요소 id) 로 문서 URL 을 준다.
  function codeFrameFor(box) {
    var f = global.document.createElement('iframe');
    f.className = 'sf-code-frame';
    f.setAttribute('sandbox', 'allow-scripts allow-pointer-lock');
    f.setAttribute('allow', 'autoplay; fullscreen');
    var name = box.querySelector('.sf-code-name');
    f.setAttribute('title', name ? name.textContent : 'code');
    var el = box.closest ? box.closest('[data-el-id]') : null;
    var urlFn = global.SlideFlowCodeUrl;
    if (typeof urlFn === 'function' && el) f.src = urlFn(el.getAttribute('data-el-id'));
    else f.srcdoc = box.getAttribute('data-sf-code') || '';
    return f;
  }
  function syncCode(root) {
    if (!root || !root.querySelectorAll) return;
    toArray(root.querySelectorAll('.sf-code-box[data-sf-code]')).forEach(function (box) {
      var slide = box.closest ? box.closest('.sf-slide') : null;
      // sf:slidechange 는 덱 인스턴스만 보내므로 편집 캔버스에서는 불리지 않는다
      var on = !!slide && slide.classList.contains('sf-current');
      var frame = box.querySelector('.sf-code-frame');
      if (on && !frame) {
        box.appendChild(codeFrameFor(box));
        box.classList.add('sf-code-live');
      } else if (!on && frame) {
        box.removeChild(frame);
        box.classList.remove('sf-code-live');
      }
    });
  }
  function stopCode(root) {
    if (!root || !root.querySelectorAll) return;
    toArray(root.querySelectorAll('.sf-code-frame')).forEach(function (f) {
      if (f.parentNode) {
        f.parentNode.classList.remove('sf-code-live');
        f.parentNode.removeChild(f);
      }
    });
  }
  function syncCodeOnSlide(e) {
    syncCode(e.target);
  }
  function stopCameoStreams(root) {
    if (!root || !root.querySelectorAll) return;
    toArray(root.querySelectorAll('.sf-cameo-box')).forEach(function (box) {
      box.classList.remove('sf-cameo-live');
      var vid = box.querySelector('.sf-cameo-video');
      if (vid && vid.srcObject) {
        if (vid.srcObject.getTracks) {
          vid.srcObject.getTracks().forEach(function (t) { try { t.stop(); } catch (err) {} });
        }
        vid.srcObject = null;
      }
    });
    if (root._sfCameoStream && root._sfCameoStream.getTracks) {
      root._sfCameoStream.getTracks().forEach(function (t) { try { t.stop(); } catch (err) {} });
    }
    root._sfCameoStream = null;
  }
  function syncCameo(root) {
    if (!root || !root.querySelectorAll) return;
    var activeBoxes = toArray(root.querySelectorAll('.sf-slide.sf-current .sf-cameo-box[data-sf-cameo="true"][data-sf-autoplay="true"]'));
    if (!activeBoxes.length) {
      stopCameoStreams(root);
      return;
    }
    var md = global.navigator && global.navigator.mediaDevices;
    if (!md || !md.getUserMedia) return;
    var attach = function (stream) {
      if (!root.__slideflow) {
        if (stream && stream.getTracks) stream.getTracks().forEach(function (t) { try { t.stop(); } catch (err) {} });
        return;
      }
      root._sfCameoStream = stream;
      activeBoxes.forEach(function (box) {
        var vid = box.querySelector('.sf-cameo-video');
        if (!vid) return;
        vid.srcObject = stream;
        if (vid.play) {
          var p = vid.play();
          if (p && p.catch) p.catch(function () {});
        }
        box.classList.add('sf-cameo-live');
      });
    };
    if (root._sfCameoStream) attach(root._sfCameoStream);
    else md.getUserMedia({ video: true, audio: false }).then(attach).catch(function () {});
  }
  function syncCameoOnSlide(e) {
    syncCameo(e.target);
  }
  function fillAutoDates() {
    var text = new Date().toLocaleDateString(global.document.documentElement.lang || undefined);
    toArray(global.document.querySelectorAll('[data-sf-date="auto"]')).forEach(function (el) {
      el.textContent = text;
    });
  }
  if (global.document) {
    global.document.addEventListener('sf:slidechange', syncMedia);
    global.document.addEventListener('sf:slidechange', syncCameoOnSlide);
    global.document.addEventListener('sf:slidechange', syncCodeOnSlide);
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

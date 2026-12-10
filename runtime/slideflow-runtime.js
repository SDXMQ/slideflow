/*!
 * SlideFlow runtime v0.0.1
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
 *   추가 프리셋: 퇴장(fade-out, slide-out-*, zoom-out, blur-out), 강조(pulse, shake, glow)
 */
(function (global) {
  'use strict';

  var VERSION = '0.0.1';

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
   * 순서는 data-anim-order(있으면) → 문서 순서.
   */
  function buildSteps(slide) {
    var els = toArray(slide.querySelectorAll('.sf-el[data-anim]'));
    els = els
      .map(function (el, i) { return { el: el, i: i, order: num(el.getAttribute('data-anim-order'), Infinity) }; })
      .sort(function (a, b) { return a.order === b.order ? a.i - b.i : a.order - b.order; })
      .map(function (x) { return x.el; });

    var steps = [];
    var cur = null;
    var prevStart = 0;
    var prevEnd = 0;

    els.forEach(function (el) {
      var name = el.getAttribute('data-anim');
      if (!name || name === 'none') return;
      var def = resolvePreset(name, el);
      if (!def) {
        warn('알 수 없는 애니메이션 프리셋: ' + name, el);
        return;
      }
      var trigger = el.getAttribute('data-anim-trigger') || 'on-click';
      if (trigger === 'on-click' || !cur) {
        cur = { items: [], auto: trigger !== 'on-click' };
        steps.push(cur);
        prevStart = 0;
        prevEnd = 0;
      }
      var duration = num(el.getAttribute('data-anim-duration'), def.duration);
      var delay = num(el.getAttribute('data-anim-delay'), 0);
      var iterations = num(el.getAttribute('data-anim-iterations'), 1);
      var base = trigger === 'after-previous' ? prevEnd : trigger === 'with-previous' ? prevStart : 0;
      var start = base + delay;
      cur.items.push({
        el: el,
        def: def,
        start: start,
        duration: duration,
        iterations: iterations,
        easing: el.getAttribute('data-anim-easing') || def.easing
      });
      prevStart = start;
      prevEnd = start + duration * (iterations === Infinity ? 1 : iterations);
    });
    return steps;
  }

  /* ───────────────────────── 컨트롤러 ───────────────────────── */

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
        debug: root.hasAttribute('data-debug')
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
    var slides = toArray(stage.querySelectorAll(':scope > .sf-slide'));
    var steps = slides.map(buildSteps);
    var index = -1;
    var stepsDone = 0;
    var running = [];       // 현재 단계의 Animation 객체
    var transitionAnims = [];
    var autoTimer = 0;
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
      emit('layout', { scale: s, offsetX: ox, offsetY: oy });
    }

    /* ── 요소 상태 ── */
    function resetSlide(i) {
      steps[i].forEach(function (step) {
        step.items.forEach(function (it) {
          it.el.getAnimations().forEach(function (a) { a.cancel(); });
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
      running.forEach(finishNow);
      running = [];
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
      transitionAnims.forEach(function (a) { a.finish(); });
      transitionAnims = [];
    }

    function runTransition(from, to, backward) {
      var kind = to.getAttribute('data-transition') || 'none';
      var dur = num(to.getAttribute('data-transition-duration'), 500);
      var easing = to.getAttribute('data-transition-easing') || 'cubic-bezier(.4,0,.2,1)';
      if (!from || kind === 'none' || reducedMotion() || dur <= 0) return 0;

      var dir = backward ? -1 : 1;
      var inKf;
      var outKf = null;
      if (kind === 'slide') {
        inKf = [{ transform: 'translateX(' + 100 * dir + '%)' }, { transform: 'none' }];
        outKf = [{ transform: 'none' }, { transform: 'translateX(' + -100 * dir + '%)' }];
      } else if (kind === 'zoom') {
        inKf = [{ opacity: 0, transform: 'scale(.85)' }, { opacity: 1, transform: 'none' }];
        outKf = [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: 'scale(1.1)' }];
      } else {
        inKf = [{ opacity: 0 }, { opacity: 1 }]; // fade (알 수 없는 값도 fade로)
      }

      from.classList.add('sf-leaving');
      to.style.zIndex = '1';
      var timing = { duration: dur, easing: easing };
      var a = to.animate(inKf, timing);
      transitionAnims.push(a);
      if (outKf) transitionAnims.push(from.animate(outKf, timing));
      a.addEventListener('finish', function () {
        from.classList.remove('sf-leaving');
        to.style.zIndex = '';
      });
      a.addEventListener('cancel', function () {
        from.classList.remove('sf-leaving');
        to.style.zIndex = '';
      });
      return dur;
    }

    /* ── 공개 API ── */

    /**
     * 슬라이드 i로 이동.
     * options.atEnd: 모든 애니메이션이 끝난 상태로 보여 준다 (뒤로 가기).
     * options.instant: 전환·자동 재생 애니메이션 없이 즉시.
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
      if (from && from !== to) resetSlide(index);
      if (from) from.classList.remove('sf-current');
      to.classList.add('sf-current');
      index = i;

      var transDur = o.instant ? 0 : runTransition(from !== to ? from : null, to, backward);

      if (o.atEnd) {
        applyState(i, steps[i].length);
      } else {
        applyState(i, 0);
        if (steps[i].length && steps[i][0].auto) {
          if (o.instant) {
            applyState(i, 1);
          } else {
            stepsDone = 1;
            var step = steps[i][0];
            autoTimer = setTimeout(function () { playStep(step, false); }, transDur);
          }
        }
      }

      if (opts.hash && global.history && global.location) {
        var h = '#/' + (i + 1);
        if (global.location.hash !== h) global.history.replaceState(null, '', h);
      }
      emit('slidechange', { index: i, total: slides.length, step: stepsDone });
    };

    /** 다음 클릭 단계 재생, 남은 단계가 없으면 다음 슬라이드. 재생 중이면 끝까지 건너뛴다. */
    this.next = function () {
      if (transitionAnims.length) finishTransition();
      if (isRunning()) {
        stopRunning();
        return;
      }
      var list = steps[index];
      if (stepsDone < list.length) {
        stopRunning();
        playStep(list[stepsDone], false);
        stepsDone++;
        emit('step', { index: index, step: stepsDone, total: list.length });
      } else if (index < slides.length - 1) {
        self.goTo(index + 1);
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

    this.first = function () { self.goTo(0); };
    this.last = function () { self.goTo(slides.length - 1); };
    this.layout = layout;
    this.state = function () {
      return { index: index, step: stepsDone, steps: steps[index] ? steps[index].length : 0, total: slides.length, scale: scale };
    };
    /** 에디터 미리보기용: 슬라이드 i를 단계 n개 완료 상태로 즉시 표시 */
    this.render = function (i, n) {
      self.goTo(i, { instant: true, force: true });
      applyState(index, Math.max(0, Math.min(steps[index].length, n | 0)));
    };
    this.destroy = function () {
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

  var api = {
    version: VERSION,
    init: init,
    buildSteps: buildSteps,
    resolvePreset: resolvePreset,
    presets: { entrances: ENTRANCES, emphases: EMPHASES }
  };
  global.SlideFlow = api;

  /* ── 삽입 탭: 미디어 재생 / 자동 날짜 ───────────────────────────
   * 슬라이드가 바뀌면 다른 슬라이드의 비디오·오디오를 멈추고,
   * 현재 슬라이드의 data-sf-autoplay 미디어를 처음부터 재생한다. */
  function syncMedia(e) {
    var root = e.target;
    if (!root || !root.querySelectorAll || !e.detail) return;
    toArray(root.querySelectorAll('.sf-slide')).forEach(function (slide, i) {
      toArray(slide.querySelectorAll('video, audio')).forEach(function (m) {
        if (i !== e.detail.index) {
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

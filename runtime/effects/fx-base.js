/*!
 * SlideFlow effects — base
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 선택형 효과 모듈의 공통 기반. core 내보내기는 문서가 JS 효과를 하나라도 쓸 때만
 * 이 파일과 필요한 모듈(ambient/scene3d/motion/text/transitions3d)을 인라인한다.
 *
 * 본 런타임(slideflow-runtime.js)을 고치지 않고 붙는다: 슬라이드·요소의 클래스
 * (sf-current / sf-leaving / sf-pending / sf-gone) 변화를 MutationObserver 로 보고
 * 효과를 켜고 끈다. 전환은 덱의 sf:slidechange 이벤트를 듣는다.
 *
 * 모듈 등록:
 *   SlideFlowFx.slide(fn)                 fn(slideEl, ctx) → stop 함수. 슬라이드가 보이는 동안 실행
 *   SlideFlowFx.element(sel, fn, opts)    fn(el, ctx) → stop 함수. 요소가 화면에 나타나 있는 동안 실행
 *                                         opts.afterEntrance: 등장 애니메이션이 끝난 뒤 시작
 *   SlideFlowFx.change(fn)                fn(detail, deckEl, ctx) — 슬라이드가 바뀔 때 (전환 모듈)
 * ctx: { reduced, deck, scale(), pointer }  pointer: 덱 위 마우스 위치 -1..1 ({x, y})
 *
 * 내보낸 HTML 은 로드 때 있는 .sf-deck 에 자동으로 붙는다. 나중에 만든 덱(에디터 미리보기)은
 * SlideFlowFx.attach(deck) / SlideFlowFx.detach(deck) 로 붙이고 뗀다.
 */
(function (global) {
  'use strict';
  if (global.SlideFlowFx) return;

  var slideMods = [];
  var elMods = [];
  var changeMods = [];
  var decks = [];

  function toArray(l) { return Array.prototype.slice.call(l); }
  function reduced() {
    return !!(global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches);
  }
  function num(v, d) {
    var n = parseFloat(v);
    return isFinite(n) ? n : d;
  }

  function makeCtx(deck) {
    var ctx = {
      deck: deck,
      reduced: reduced(),
      pointer: { x: 0, y: 0, active: false },
      scale: function () { return num(deck.style.getPropertyValue('--sf-scale'), 1); }
    };
    deck.addEventListener('pointermove', function (e) {
      var r = deck.getBoundingClientRect();
      if (!r.width || !r.height) return;
      ctx.pointer.x = ((e.clientX - r.left) / r.width) * 2 - 1;
      ctx.pointer.y = ((e.clientY - r.top) / r.height) * 2 - 1;
      ctx.pointer.active = true;
    });
    deck.addEventListener('pointerleave', function () {
      ctx.pointer.x = 0;
      ctx.pointer.y = 0;
      ctx.pointer.active = false;
    });
    return ctx;
  }

  function visible(slide) {
    var c = slide.classList;
    return c.contains('sf-current') || c.contains('sf-leaving') || c.contains('sf-fx-leaving');
  }
  function shown(el, slide) {
    return visible(slide) && !el.classList.contains('sf-pending') && !el.classList.contains('sf-gone');
  }

  function attach(deck) {
    if (deck.__sfFx) return;
    var ctx = makeCtx(deck);
    var running = []; // { key, target, mod, stop }
    var queued = false;

    function find(target, mod) {
      for (var i = 0; i < running.length; i++) if (running[i].target === target && running[i].mod === mod) return i;
      return -1;
    }
    function stopAt(i) {
      var r = running[i];
      running.splice(i, 1);
      try { if (typeof r.stop === 'function') r.stop(); } catch (e) { warn(e); }
    }
    function start(target, mod, fn) {
      var rec = { target: target, mod: mod, stop: null };
      running.push(rec);
      try { rec.stop = fn(target, ctx); } catch (e) { warn(e); }
    }

    function sync() {
      queued = false;
      ctx.reduced = reduced();
      var slides = toArray(deck.querySelectorAll('.sf-slide'));
      slides.forEach(function (slide) {
        var vis = visible(slide);
        slideMods.forEach(function (mod) {
          var i = find(slide, mod);
          if (vis && i < 0) start(slide, mod, mod.fn);
          else if (!vis && i >= 0) stopAt(i);
        });
        elMods.forEach(function (mod) {
          toArray(slide.querySelectorAll(mod.sel)).forEach(function (el) {
            var on = shown(el, slide);
            var i = find(el, mod);
            if (on && i < 0) start(el, mod, mod.fn);
            else if (!on && i >= 0) stopAt(i);
          });
        });
      });
    }
    function queue() {
      if (queued) return;
      queued = true;
      Promise.resolve().then(sync);
    }

    var mo = new MutationObserver(queue);
    mo.observe(deck, { subtree: true, attributes: true, attributeFilter: ['class'] });
    function onChange(e) {
      changeMods.forEach(function (fn) {
        try { fn(e.detail, deck, ctx); } catch (err) { warn(err); }
      });
      queue();
    }
    deck.addEventListener('sf:slidechange', onChange);
    deck.__sfFx = {
      sync: sync,
      ctx: ctx,
      // 덱을 DOM 에서 뗄 때 (에디터 미리보기·슬라이드 쇼 종료) 모든 효과를 멈춘다
      destroy: function () {
        mo.disconnect();
        deck.removeEventListener('sf:slidechange', onChange);
        while (running.length) stopAt(running.length - 1);
        decks.splice(decks.indexOf(deck), 1);
        delete deck.__sfFx;
      }
    };
    decks.push(deck);
    sync();
  }

  function detach(deck) {
    if (deck && deck.__sfFx) deck.__sfFx.destroy();
  }

  function warn(e) {
    if (global.console) global.console.warn('[SlideFlow fx]', e);
  }

  /** afterEntrance 대기 중인 시작을 실행 (등장 애니메이션 finished 후) */
  function wrapAfter(fn) {
    return function (el, ctx) {
      var stopped = false;
      var stop = null;
      var anims = el.getAnimations ? el.getAnimations().filter(function (a) { return !a.sfFx; }) : [];
      var go = function () {
        if (stopped) return;
        stop = fn(el, ctx);
      };
      if (anims.length) Promise.all(anims.map(function (a) { return a.finished; })).then(go, go);
      else go();
      return function () {
        stopped = true;
        if (typeof stop === 'function') stop();
      };
    };
  }

  var api = {
    version: '0.1.0',
    slide: function (fn) { slideMods.push({ fn: fn }); refresh(); },
    element: function (sel, fn, opts) {
      var o = opts || {};
      elMods.push({ sel: sel, fn: o.afterEntrance ? wrapAfter(fn) : fn });
      refresh();
    },
    change: function (fn) { changeMods.push(fn); },
    reduced: reduced,
    num: num,
    toArray: toArray,
    warn: warn,

    /**
     * 캔버스 rAF 루프. container 안에 스테이지 크기 canvas 를 만들고 stage 좌표로 그리게 한다.
     * draw(g, W, H, t, dt) 가 false 를 돌려주면 루프 종료. 해상도는 화면 배율에 맞춰 줄인다
     * (소프트웨어 렌더링 PC 대비). reduced-motion 이면 한 프레임만 그린다.
     */
    canvasLoop: function (container, ctx, draw) {
      var W = num(ctx.deck.getAttribute('data-width'), 1920);
      var H = num(ctx.deck.getAttribute('data-height'), 1080);
      var c = global.document.createElement('canvas');
      c.className = 'sf-fx-canvas';
      c.setAttribute('aria-hidden', 'true');
      container.appendChild(c);
      var g = c.getContext('2d');
      if (!g) {
        container.removeChild(c);
        return function () {};
      }
      var k = 0;
      function size() {
        var nk = Math.max(0.25, Math.min(1, ctx.scale() * Math.min(global.devicePixelRatio || 1, 1.5)));
        if (Math.abs(nk - k) < 0.05) return;
        k = nk;
        c.width = Math.round(W * k);
        c.height = Math.round(H * k);
      }
      var raf = 0;
      var last = 0;
      var t0 = 0;
      function frame(now) {
        raf = 0;
        if (!t0) t0 = now;
        var dt = last ? Math.min(0.05, (now - last) / 1000) : 0;
        last = now;
        size();
        g.setTransform(k, 0, 0, k, 0, 0);
        g.clearRect(0, 0, W, H);
        var more = draw(g, W, H, (now - t0) / 1000, dt);
        if (more !== false && !ctx.reduced) raf = global.requestAnimationFrame(frame);
      }
      raf = global.requestAnimationFrame(frame);
      return function () {
        if (raf) global.cancelAnimationFrame(raf);
        raf = 0;
        if (c.parentNode) c.parentNode.removeChild(c);
      };
    },

    /** 이 요소에 효과 모듈이 붙인 애니메이션 표시 (afterEntrance 대기에서 제외) */
    mark: function (anim) {
      anim.sfFx = true;
      return anim;
    },

    /** 색 목록 속성 "a,b,c" → 배열 (비면 기본값) */
    colors: function (el, attr, fallback) {
      var v = (el.getAttribute(attr) || '').split(',').map(function (s) { return s.trim(); }).filter(Boolean);
      return v.length ? v : fallback;
    }
  };
  global.SlideFlowFx = api;

  function refresh() {
    decks.forEach(function (d) { if (d.__sfFx) d.__sfFx.sync(); });
  }

  function boot() {
    toArray(global.document.querySelectorAll('.sf-deck')).forEach(attach);
  }
  api.attach = attach;
  api.detach = detach;
  if (global.document) {
    if (global.document.readyState === 'loading') global.document.addEventListener('DOMContentLoaded', boot);
    else boot();
  }
})(typeof window !== 'undefined' ? window : this);

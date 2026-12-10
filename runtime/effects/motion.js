/*!
 * SlideFlow effects — motion (요소 상시 모션 · 키프레임 · 이동 경로 · 3D 기울이기/돌출)
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 마크업 (core 출력, .sf-el 속성):
 *   data-fx-motion="float|pulse|glow|spin|sway" data-fx-motion-speed="1" data-fx-motion-amount="0.5" [data-fx-motion-color]
 *   data-fx-keyframes='{"d":2000,"r":true,"e":"ease-in-out","f":[[offset,x,y,scale,rotate,opacity],...]}'
 *   data-fx-path='{"d":3000,"r":false,"a":true,"e":"linear","p":[[dx,dy],...]}'
 *   data-fx-tilt="12"                     마우스를 따라 기울어짐 (최대 각도)
 *   class="sf-fx-extrude" [data-fx-extrude="spin"]   돌출 텍스트 (그림자는 core 가 인라인)
 *
 * 요소의 기본 transform(회전)과 등장 애니메이션(transform)을 건드리지 않도록 CSS 개별 변환
 * 속성(translate / scale / rotate)만 움직인다. 모두 등장 애니메이션이 끝난 뒤 시작한다.
 */
(function (global) {
  'use strict';
  var fx = global.SlideFlowFx;
  if (!fx) return;
  var num = fx.num;

  function json(el, attr) {
    try { return JSON.parse(el.getAttribute(attr) || 'null'); } catch (e) { fx.warn(e); return null; }
  }
  function needs3d(el) {
    var slide = el.closest('.sf-slide');
    if (slide) slide.classList.add('sf-fx-3d');
  }

  /* 상시 모션: CSS 애니메이션 클래스 */
  fx.element('[data-fx-motion]', function (el, ctx) {
    if (ctx.reduced) return null;
    var kind = el.getAttribute('data-fx-motion');
    var cls = 'sf-fx-m-' + kind;
    el.style.setProperty('--sf-fx-speed', String(Math.max(0.1, num(el.getAttribute('data-fx-motion-speed'), 1))));
    el.style.setProperty('--sf-fx-amount', String(Math.max(0, Math.min(1, num(el.getAttribute('data-fx-motion-amount'), 0.5)))));
    var c = el.getAttribute('data-fx-motion-color');
    if (c) el.style.setProperty('--sf-fx-color', c);
    el.classList.add(cls);
    return function () { el.classList.remove(cls); };
  }, { afterEntrance: true });

  /* 키프레임 */
  fx.element('[data-fx-keyframes]', function (el, ctx) {
    var k = json(el, 'data-fx-keyframes');
    if (!k || !k.f || k.f.length < 2) return null;
    var frames = k.f.map(function (f) {
      return {
        offset: Math.max(0, Math.min(1, f[0])),
        translate: f[1] + 'px ' + f[2] + 'px',
        scale: String(f[3]),
        rotate: f[4] + 'deg',
        opacity: f[5]
      };
    }).sort(function (a, b) { return a.offset - b.offset; });
    if (ctx.reduced) {
      // 움직임 없이 마지막 상태만
      var last = frames[frames.length - 1];
      return applyStatic(el, last);
    }
    var a = fx.mark(el.animate(frames, {
      duration: Math.max(50, k.d || 1000),
      iterations: k.r ? Infinity : 1,
      easing: k.e || 'ease-in-out',
      fill: 'forwards'
    }));
    return function () { a.cancel(); };
  }, { afterEntrance: true });

  function applyStatic(el, f) {
    var a = fx.mark(el.animate([f, f], { duration: 1, fill: 'forwards' }));
    return function () { a.cancel(); };
  }

  /* 이동 경로 (꺾은선) */
  fx.element('[data-fx-path]', function (el, ctx) {
    var k = json(el, 'data-fx-path');
    if (!k || !k.p || k.p.length < 2) return null;
    var p = k.p;
    var lens = [0];
    for (var i = 1; i < p.length; i++) {
      lens.push(lens[i - 1] + Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]));
    }
    var total = lens[lens.length - 1] || 1;
    var frames = p.map(function (pt, i) {
      var f = { offset: lens[i] / total, translate: pt[0] + 'px ' + pt[1] + 'px' };
      if (k.a) {
        var j = Math.min(i, p.length - 2);
        var ang = Math.atan2(p[j + 1][1] - p[j][1], p[j + 1][0] - p[j][0]) * 180 / Math.PI;
        f.rotate = ang.toFixed(1) + 'deg';
      }
      return f;
    });
    if (ctx.reduced) return applyStatic(el, frames[frames.length - 1]);
    var a = fx.mark(el.animate(frames, {
      duration: Math.max(50, k.d || 2000),
      iterations: k.r ? Infinity : 1,
      easing: k.e || 'linear',
      fill: 'forwards'
    }));
    return function () { a.cancel(); };
  }, { afterEntrance: true });

  /* 3D 기울이기: 마우스 위치에 따라 축-각 회전 (rotate: x y 0 각도) */
  fx.element('[data-fx-tilt]', function (el, ctx) {
    if (ctx.reduced) return null;
    needs3d(el);
    var max = Math.max(1, Math.min(45, num(el.getAttribute('data-fx-tilt'), 12)));
    var raf = 0, cx = 0, cy = 0, tx = 0, ty = 0;
    function onMove(e) {
      var r = el.getBoundingClientRect();
      if (!r.width) return;
      tx = Math.max(-1, Math.min(1, ((e.clientX - r.left) / r.width) * 2 - 1));
      ty = Math.max(-1, Math.min(1, ((e.clientY - r.top) / r.height) * 2 - 1));
    }
    function onLeave() { tx = 0; ty = 0; }
    function frame() {
      cx += (tx - cx) * 0.12;
      cy += (ty - cy) * 0.12;
      var mag = Math.min(1, Math.hypot(cx, cy));
      el.style.rotate = mag < 0.001 ? '' : (-cy).toFixed(3) + ' ' + cx.toFixed(3) + ' 0 ' + (mag * max).toFixed(2) + 'deg';
      raf = global.requestAnimationFrame(frame);
    }
    ctx.deck.addEventListener('pointermove', onMove);
    ctx.deck.addEventListener('pointerleave', onLeave);
    raf = global.requestAnimationFrame(frame);
    return function () {
      global.cancelAnimationFrame(raf);
      ctx.deck.removeEventListener('pointermove', onMove);
      ctx.deck.removeEventListener('pointerleave', onLeave);
      el.style.rotate = '';
    };
  });

  /* 돌출 텍스트 회전 */
  fx.element('.sf-fx-extrude[data-fx-extrude~="spin"]', function (el, ctx) {
    if (ctx.reduced) return null;
    needs3d(el);
    el.classList.add('sf-fx-extrude-spin');
    return function () { el.classList.remove('sf-fx-extrude-spin'); };
  }, { afterEntrance: true });
})(typeof window !== 'undefined' ? window : this);

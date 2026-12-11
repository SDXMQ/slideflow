/*!
 * SlideFlow effects — transitions3d (모프 · 정육면체 · 3D 뒤집기 · 기울기 전환)
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 마크업: <section class="sf-slide" data-transition="morph|cube|flip3d|tilt" data-transition-duration ...>
 *         모프 짝: .sf-el[data-fx-morph="키"] (연속한 두 슬라이드에서 같은 키끼리)
 *
 * 본 런타임은 모르는 전환 이름을 fade 로 재생한다. 이 모듈은 sf:slidechange 때 그 fade 를
 * 취소하고 CSS 3D / FLIP 애니메이션으로 바꿔 재생한다 (같은 길이라 자동 재생 타이밍은 그대로).
 */
(function (global) {
  'use strict';
  var fx = global.SlideFlowFx;
  if (!fx) return;
  var num = fx.num;
  var KINDS = { morph: 1, cube: 1, flip3d: 1, tilt: 1 };

  function box(el) {
    var s = el.style;
    var x = parseFloat(s.left) || 0, y = parseFloat(s.top) || 0, w = parseFloat(s.width) || 1, h = parseFloat(s.height) || 1;
    var m = /rotate\((-?[\d.]+)deg\)/.exec(s.transform || '');
    return { cx: x + w / 2, cy: y + h / 2, w: w, h: h, r: m ? parseFloat(m[1]) : 0 };
  }

  function morph(from, to, timing, hidden) {
    var anims = [];
    var prev = {};
    fx.toArray(from.querySelectorAll('.sf-el[data-fx-morph]')).forEach(function (el) {
      prev[el.getAttribute('data-fx-morph')] = el;
    });
    fx.toArray(to.querySelectorAll('.sf-el[data-fx-morph]')).forEach(function (el) {
      var src = prev[el.getAttribute('data-fx-morph')];
      if (!src || el.classList.contains('sf-pending')) return;
      var a = box(src), b = box(el);
      src.style.visibility = 'hidden';
      hidden.push(src);
      anims.push(fx.mark(el.animate([
        {
          translate: (a.cx - b.cx) + 'px ' + (a.cy - b.cy) + 'px',
          scale: (a.w / b.w) + ' ' + (a.h / b.h),
          rotate: (a.r - b.r) + 'deg'
        },
        { translate: '0px 0px', scale: '1 1', rotate: '0deg' }
      ], timing)));
    });
    // 이전 슬라이드를 위에 두고 사라지게: 짝 없는 요소는 그 아래에서 드러난다
    from.style.zIndex = '2';
    anims.push(fx.mark(from.animate([{ opacity: 1 }, { opacity: 0 }], timing)));
    return anims;
  }

  function threeD(kind, from, to, timing, dir) {
    var stage = to.parentNode;
    stage.style.perspective = '2400px';
    var A, B;
    if (kind === 'cube') {
      from.style.transformOrigin = dir > 0 ? '100% 50%' : '0% 50%';
      to.style.transformOrigin = dir > 0 ? '0% 50%' : '100% 50%';
      A = [{ transform: 'none' }, { transform: 'translateX(' + -100 * dir + '%) rotateY(' + -90 * dir + 'deg)' }];
      B = [{ transform: 'translateX(' + 100 * dir + '%) rotateY(' + 90 * dir + 'deg)' }, { transform: 'none' }];
    } else if (kind === 'flip3d') {
      A = [{ transform: 'none' }, { transform: 'rotateY(' + 90 * dir + 'deg) scale(.85)', offset: 0.5 }, { transform: 'rotateY(' + 180 * dir + 'deg)' }];
      B = [{ transform: 'rotateY(' + -180 * dir + 'deg)' }, { transform: 'rotateY(' + -90 * dir + 'deg) scale(.85)', offset: 0.5 }, { transform: 'none' }];
    } else {
      A = [{ transform: 'none', opacity: 1 }, { transform: 'translateX(' + -60 * dir + '%) rotateY(' + 35 * dir + 'deg) scale(.7)', opacity: 0 }];
      B = [{ transform: 'translateX(' + 60 * dir + '%) rotateY(' + -35 * dir + 'deg) scale(.7)', opacity: 0 }, { transform: 'none', opacity: 1 }];
    }
    from.classList.add('sf-fx-3d-face');
    to.classList.add('sf-fx-3d-face');
    return [fx.mark(from.animate(A, timing)), fx.mark(to.animate(B, timing))];
  }

  fx.change(function (detail, deck, ctx) {
    var st = deck.__sfFxTrans || (deck.__sfFxTrans = { prev: -1, prevEl: null, done: null });
    if (st.done) st.done();
    // detail.index 는 숨긴 슬라이드를 뺀 번호라 querySelectorAll 목록과 다를 수 있다. 요소로 기억한다.
    var prevIndex = st.prev;
    var from = st.prevEl;
    var to = deck.querySelector('.sf-slide.sf-current');
    st.prev = detail.index;
    st.prevEl = to;
    if (!to || !from || from === to || ctx.reduced) return;
    var kind = to.getAttribute('data-transition');
    // 본 런타임이 전환을 재생 중일 때만 (즉시 이동이면 sf-leaving 이 없다)
    if (!KINDS[kind] || !from.classList.contains('sf-leaving')) return;

    to.getAnimations().forEach(function (a) { a.cancel(); });
    from.getAnimations().forEach(function (a) { a.cancel(); });
    from.classList.add('sf-fx-leaving');
    var timing = {
      duration: Math.max(1, num(to.getAttribute('data-transition-duration'), 500)),
      easing: to.getAttribute('data-transition-easing') || 'cubic-bezier(.4,0,.2,1)'
    };
    var dir = detail.index < prevIndex ? -1 : 1;
    var hidden = [];
    var anims = kind === 'morph' ? morph(from, to, timing, hidden) : threeD(kind, from, to, timing, dir);

    var cleaned = false;
    function cleanup() {
      if (cleaned) return;
      cleaned = true;
      anims.forEach(function (a) { a.cancel(); });
      from.classList.remove('sf-fx-leaving', 'sf-fx-3d-face');
      to.classList.remove('sf-fx-3d-face');
      from.style.zIndex = '';
      from.style.transformOrigin = '';
      to.style.transformOrigin = '';
      to.parentNode.style.perspective = '';
      hidden.forEach(function (el) { el.style.visibility = ''; });
      if (st.done === cleanup) st.done = null;
    }
    st.done = cleanup;
    Promise.all(anims.map(function (a) { return a.finished; })).then(cleanup, function () {});
  });
})(typeof window !== 'undefined' ? window : this);

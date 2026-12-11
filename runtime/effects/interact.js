/*!
 * SlideFlow effects — interact
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 요소 인터랙션 (클릭·마우스 올리기 → 보이기/숨기기/바꾸기, 효과 재생, 슬라이드 이동, 링크).
 *
 * 마크업:
 *   .sf-el[data-int='[{"trigger":"click|hover","action":{"type":…}}]'] tabindex="0" [role="button"] data-noadvance
 *   .sf-el[data-int-hidden].sf-int-hidden   처음에 숨김. 슬라이드에 들어올 때마다 다시 숨긴다
 * action.type: show|hide|toggle {targets: [요소 id]}, play {target, preset}, goToSlide {slideId},
 *              nextSlide, prevSlide, openLink {url}, script {name} (SlideFlow.on 으로 등록한 함수)
 * 키보드: Tab 으로 초점, Enter·Space 로 클릭 동작. 마우스 올리기 동작은 초점을 받을 때도 실행한다.
 */
(function (global) {
  'use strict';
  var Fx = global.SlideFlowFx;
  if (!Fx) return;

  function toArray(l) { return Array.prototype.slice.call(l); }
  function slideOf(el) { return el.closest('.sf-slide'); }
  function deckApi(el) {
    var d = el.closest('.sf-deck');
    return d && d.__slideflow;
  }
  function byId(slide, id) {
    var list = slide.querySelectorAll('[data-el-id]');
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute('data-el-id') === id) return list[i];
    return null;
  }
  function setShown(t, on) {
    t.classList.add('sf-int-fade');
    t.classList.toggle('sf-int-hidden', !on);
  }
  function safeUrl(u) { return /^(https?:|mailto:)/i.test(String(u || '').trim()); }

  function play(t, preset) {
    var SF = global.SlideFlow;
    var def = SF && SF.resolvePreset(preset, t);
    if (!def) return;
    if (def.kind === 'entrance') setShown(t, true);
    t.classList.remove('sf-int-fade');
    var reduced = global.matchMedia && global.matchMedia('(prefers-reduced-motion: reduce)').matches;
    var timing = { duration: reduced ? 0 : def.duration, easing: def.easing, fill: def.kind === 'emphasis' ? 'none' : 'forwards' };
    var a = t.animate(def.keyframes, timing);
    // 색·밑줄 강조처럼 안쪽 글자·SVG 를 함께 움직이는 효과
    if (def.parts) def.parts().forEach(function (pt) { pt.el.animate(pt.keyframes, timing); });
    a.addEventListener('finish', function () {
      if (def.kind === 'exit') setShown(t, false);
      if (def.kind !== 'emphasis') a.cancel();
    });
  }

  /** 동작 하나. undo: 마우스가 떠날 때 되돌리기 */
  function run(el, action, undo, trigger, ev) {
    var slide = slideOf(el);
    if (!slide || !action) return;
    var type = action.type;
    if (type === 'script') {
      var SF = global.SlideFlow;
      if (SF && SF.trigger && /^[A-Za-z][A-Za-z0-9_-]{0,63}$/.test(String(action.name || ''))) {
        SF.trigger(action.name, el, { trigger: trigger, leave: !!undo, event: ev });
      }
      return;
    }
    if (type === 'show' || type === 'hide' || type === 'toggle') {
      (action.targets || []).forEach(function (id) {
        var t = byId(slide, id);
        if (!t) return;
        if (type === 'toggle') setShown(t, t.classList.contains('sf-int-hidden'));
        else setShown(t, (type === 'show') !== !!undo);
      });
      return;
    }
    if (undo) return;
    var api = deckApi(el);
    if (type === 'play') {
      var t = byId(slide, action.target);
      if (t) play(t, action.preset);
    } else if (type === 'goToSlide') {
      if (api && api.goToId) api.goToId(action.slideId);
    } else if (type === 'nextSlide') {
      if (api) api.next();
    } else if (type === 'prevSlide') {
      if (api) api.prev();
    } else if (type === 'openLink') {
      if (safeUrl(action.url)) global.open(String(action.url).trim(), '_blank', 'noopener');
    }
  }

  function parse(el) {
    try {
      var list = JSON.parse(el.getAttribute('data-int') || '[]');
      return Array.isArray(list) ? list : [];
    } catch (e) {
      return [];
    }
  }

  // 슬라이드에 들어올 때마다 처음 상태로 (숨긴 요소는 다시 숨김)
  Fx.slide(function (slide) {
    toArray(slide.querySelectorAll('[data-int-hidden]')).forEach(function (t) {
      t.classList.remove('sf-int-fade');
      t.classList.add('sf-int-hidden');
    });
    return null;
  });

  Fx.element('[data-int]', function (el) {
    var list = parse(el);
    var clicks = list.filter(function (i) { return (i.trigger || 'click') === 'click'; });
    var hovers = list.filter(function (i) { return i.trigger === 'hover'; });
    var over = false;
    var offs = [];
    function on(type, fn) {
      el.addEventListener(type, fn);
      offs.push(function () { el.removeEventListener(type, fn); });
    }
    function fire(set, undo, ev) { set.forEach(function (i) { run(el, i.action, undo, i.trigger || 'click', ev); }); }
    function enter(e) { if (!over) { over = true; fire(hovers, false, e); } }
    function leave(e) { if (over) { over = false; fire(hovers, true, e); } }
    if (clicks.length) {
      on('click', function (e) {
        e.stopPropagation();
        fire(clicks, false, e);
      });
      on('keydown', function (e) {
        if (e.key !== 'Enter' && e.key !== ' ') return;
        e.preventDefault();
        e.stopPropagation();
        fire(clicks, false, e);
      });
    }
    if (hovers.length) {
      on('pointerenter', enter);
      on('pointerleave', leave);
      on('focus', enter);
      on('blur', leave);
    }
    return function () {
      offs.forEach(function (f) { f(); });
      if (over) leave();
    };
  });
})(typeof window !== 'undefined' ? window : this);

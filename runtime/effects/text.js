/*!
 * SlideFlow effects — text (글자 쪼개기 · 타자기 · 스크램블 · 숫자 카운트업 · 선 그리기)
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 마크업 (core 출력, .sf-el 속성):
 *   data-fx-text="split-letters|split-words|typewriter|scramble|count-up"
 *   data-fx-text-stagger="40" (ms, 0 이면 길이에 맞춰 자동) data-fx-text-duration="1200"
 *   data-fx-draw="1200"   요소 안 SVG 선(잉크·아이콘)을 그려 나가듯 표시
 * 요소가 나타나는 순간(슬라이드 진입 또는 등장 단계) 시작하고, 슬라이드를 떠나면 원래 마크업으로 되돌린다.
 */
(function (global) {
  'use strict';
  var fx = global.SlideFlowFx;
  if (!fx) return;
  var num = fx.num;
  var doc = global.document;

  function textNodes(root) {
    var out = [];
    var w = doc.createTreeWalker(root, 4 /* SHOW_TEXT */, null);
    var n;
    while ((n = w.nextNode())) if (n.nodeValue && n.nodeValue.length) out.push(n);
    return out;
  }
  function body(el) {
    return el.querySelector('.sf-text-body') || el;
  }

  /** 텍스트 노드를 글자/단어 span 으로 쪼갠다 */
  function split(root, words) {
    var parts = [];
    textNodes(root).forEach(function (n) {
      var frag = doc.createDocumentFragment();
      n.nodeValue.split(/(\s+)/).forEach(function (tok) {
        if (!tok) return;
        if (/^\s+$/.test(tok)) {
          frag.appendChild(doc.createTextNode(tok));
          return;
        }
        // 단어 단위로 묶어 줄바꿈이 단어 중간에서 일어나지 않게 한다
        var w = doc.createElement('span');
        w.className = 'sf-fx-word';
        (words ? [tok] : Array.from(tok)).forEach(function (ch) {
          var s = doc.createElement('span');
          s.className = 'sf-fx-ch';
          s.textContent = ch;
          w.appendChild(s);
          parts.push(s);
        });
        frag.appendChild(w);
      });
      n.parentNode.replaceChild(frag, n);
    });
    return parts;
  }

  function stagger(el, n, dur) {
    var s = num(el.getAttribute('data-fx-text-stagger'), 0);
    return s > 0 ? s : Math.max(8, Math.min(120, (dur * 0.6) / Math.max(1, n)));
  }

  var KINDS = {
    'split-letters': function (el, root, dur) { return reveal(el, split(root, false), dur); },
    'split-words': function (el, root, dur) { return reveal(el, split(root, true), dur); },

    typewriter: function (el, root, dur) {
      var parts = split(root, false);
      var cursor = doc.createElement('span');
      cursor.className = 'sf-fx-cursor';
      cursor.textContent = '​';
      parts.forEach(function (p) { p.style.visibility = 'hidden'; });
      var step = stagger(el, parts.length, dur);
      var i = 0;
      var timer = 0;
      function tick() {
        if (i < parts.length) {
          parts[i].style.visibility = '';
          parts[i].parentNode.insertBefore(cursor, parts[i].nextSibling);
          i++;
          timer = global.setTimeout(tick, step);
        } else {
          timer = global.setTimeout(function () { if (cursor.parentNode) cursor.parentNode.removeChild(cursor); }, 1600);
        }
      }
      if (parts.length) parts[0].parentNode.insertBefore(cursor, parts[0]);
      tick();
      return function () { global.clearTimeout(timer); };
    },

    scramble: function (el, root, dur) {
      var GLYPHS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789#%&*+=?';
      var nodes = textNodes(root).map(function (n) { return { n: n, t: n.nodeValue }; });
      var total = nodes.reduce(function (a, x) { return a + x.t.length; }, 0) || 1;
      var raf = 0, t0 = 0;
      function frame(now) {
        if (!t0) t0 = now;
        var p = Math.min(1, (now - t0) / dur);
        var shown = Math.floor(p * total);
        var k = 0;
        nodes.forEach(function (x) {
          var s = '';
          for (var i = 0; i < x.t.length; i++, k++) {
            var ch = x.t[i];
            s += k < shown || /\s/.test(ch) ? ch : GLYPHS[(Math.random() * GLYPHS.length) | 0];
          }
          x.n.nodeValue = s;
        });
        if (p < 1) raf = global.requestAnimationFrame(frame);
      }
      raf = global.requestAnimationFrame(frame);
      return function () { global.cancelAnimationFrame(raf); };
    },

    'count-up': function (el, root, dur) {
      var RE = /-?\d[\d,]*(?:\.\d+)?/g;
      var nodes = textNodes(root).filter(function (n) { RE.lastIndex = 0; return RE.test(n.nodeValue); })
        .map(function (n) { return { n: n, t: n.nodeValue }; });
      var raf = 0, t0 = 0;
      function fmt(m, p) {
        var commas = m.indexOf(',') >= 0;
        var dec = (m.split('.')[1] || '').length;
        var v = parseFloat(m.replace(/,/g, '')) * p;
        var s = v.toFixed(dec);
        if (commas) {
          var parts = s.split('.');
          parts[0] = parts[0].replace(/\B(?=(\d{3})+(?!\d))/g, ',');
          s = parts.join('.');
        }
        return s;
      }
      function frame(now) {
        if (!t0) t0 = now;
        var x = Math.min(1, (now - t0) / dur);
        var p = 1 - Math.pow(1 - x, 3);
        nodes.forEach(function (o) { o.n.nodeValue = o.t.replace(RE, function (m) { return fmt(m, p); }); });
        if (x < 1) raf = global.requestAnimationFrame(frame);
      }
      raf = global.requestAnimationFrame(frame);
      return function () { global.cancelAnimationFrame(raf); };
    }
  };

  function reveal(el, parts, dur) {
    var step = stagger(el, parts.length, dur);
    var each = Math.max(200, dur - step * parts.length);
    var anims = parts.map(function (s, i) {
      return fx.mark(s.animate(
        [{ opacity: 0, transform: 'translateY(0.45em)', filter: 'blur(4px)' }, { opacity: 1, transform: 'none', filter: 'blur(0)' }],
        { duration: each, delay: i * step, easing: 'cubic-bezier(.2,.8,.2,1)', fill: 'backwards' }
      ));
    });
    return function () { anims.forEach(function (a) { a.cancel(); }); };
  }

  fx.element('[data-fx-text]', function (el, ctx) {
    if (ctx.reduced) return null;
    var fn = KINDS[el.getAttribute('data-fx-text')];
    if (!fn) return null;
    var root = body(el);
    var orig = root.innerHTML;
    var stop = fn(el, root, Math.max(100, num(el.getAttribute('data-fx-text-duration'), 1200)));
    return function () {
      if (typeof stop === 'function') stop();
      root.innerHTML = orig;
    };
  });

  /* 선 그리기 */
  fx.element('[data-fx-draw]', function (el, ctx) {
    if (ctx.reduced) return null;
    var dur = Math.max(100, num(el.getAttribute('data-fx-draw'), 1200));
    var shapes = fx.toArray(el.querySelectorAll('path,line,polyline,polygon,circle,ellipse,rect'));
    var anims = shapes.map(function (s, i) {
      var len = s.getTotalLength ? s.getTotalLength() : 0;
      if (!len) return null;
      return fx.mark(s.animate(
        [{ strokeDasharray: len + ' ' + len, strokeDashoffset: len }, { strokeDasharray: len + ' ' + len, strokeDashoffset: 0 }],
        { duration: dur, delay: (i * dur * 0.15) / Math.max(1, shapes.length - 1 || 1), easing: 'ease-in-out', fill: 'backwards' }
      ));
    });
    return function () { anims.forEach(function (a) { if (a) a.cancel(); }); };
  });
})(typeof window !== 'undefined' ? window : this);

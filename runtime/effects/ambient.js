/*!
 * SlideFlow effects — ambient (상시 배경 효과)
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 마크업 (core 출력, 슬라이드의 배경 이미지 다음 · 요소 앞):
 *   <div class="sf-ambient" data-ambient="aurora" data-ambient-colors="#a,#b,#c"
 *        data-ambient-speed="1" data-ambient-density="0.5" [data-ambient-grain] [data-ambient-parallax]
 *        style="(정지 화면용 배경)">[<div class="sf-ambient-grain"></div>]</div>
 * 종류: gradient, aurora, mesh, grain (CSS) / dots, snow, bokeh, stars, confetti (canvas 2D)
 *       shapes3d, particles3d 는 scene3d.js 가 SlideFlowFx.ambientKinds 에 등록한다.
 * 슬라이드가 보일 때만 돈다. reduced-motion 이면 정지 화면(캔버스는 한 프레임)만.
 */
(function (global) {
  'use strict';
  var fx = global.SlideFlowFx;
  if (!fx) return;
  var num = fx.num;
  var kinds = (fx.ambientKinds = fx.ambientKinds || {});

  /* ── CSS 블롭 (오로라·메시) ── */
  function blobs(layout) {
    return function (amb, ctx, o) {
      if (ctx.reduced) return null;
      var made = o.colors.map(function (c, i) {
        var L = layout[i % layout.length];
        var b = global.document.createElement('div');
        b.className = 'sf-amb-blob sf-amb-drift-' + (i % 3);
        b.style.cssText =
          'left:' + L[0] + '%;top:' + L[1] + '%;width:' + L[2] + '%;height:' + L[2] * 1.78 + '%;' +
          'background:radial-gradient(closest-side,' + c + ',transparent);' +
          'animation-delay:' + -i * 3.7 + 's';
        amb.appendChild(b);
        return b;
      });
      return function () {
        made.forEach(function (b) { if (b.parentNode) b.parentNode.removeChild(b); });
      };
    };
  }
  kinds.aurora = blobs([[-10, -30, 70], [35, -25, 60], [10, 20, 55], [50, 10, 65]]);
  kinds.mesh = blobs([[-20, -30, 70], [50, -30, 70], [-20, 30, 70], [50, 30, 70]]);

  /* ── 캔버스 입자 ── */
  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(list) { return list[(Math.random() * list.length) | 0]; }
  var CAP = { dots: 140, snow: 260, bokeh: 40, stars: 300, confetti: 220 };
  function count(kind, density, min) {
    return Math.max(min, Math.round(CAP[kind] * Math.max(0, Math.min(1, density))));
  }

  kinds.dots = function (amb, ctx, o) {
    var W, H;
    var ps = [];
    return fx.canvasLoop(amb, ctx, function (g, w, h, t, dt) {
      if (!ps.length) {
        W = w; H = h;
        for (var i = 0, n = count('dots', o.density, 20); i < n; i++) {
          ps.push({ x: rnd(0, W), y: rnd(0, H), vx: rnd(-20, 20), vy: rnd(-20, 20), r: rnd(2, 5), c: pick(o.colors) });
        }
      }
      var link = 160;
      g.lineWidth = 1;
      for (var a = 0; a < ps.length; a++) {
        var p = ps[a];
        p.x += p.vx * dt * o.speed; p.y += p.vy * dt * o.speed;
        if (p.x < 0 || p.x > W) p.vx *= -1;
        if (p.y < 0 || p.y > H) p.vy *= -1;
        for (var b = a + 1; b < ps.length; b++) {
          var q = ps[b];
          var dx = p.x - q.x, dy = p.y - q.y;
          var d2 = dx * dx + dy * dy;
          if (d2 < link * link) {
            g.globalAlpha = 0.35 * (1 - Math.sqrt(d2) / link);
            g.strokeStyle = p.c;
            g.beginPath(); g.moveTo(p.x, p.y); g.lineTo(q.x, q.y); g.stroke();
          }
        }
      }
      g.globalAlpha = 0.85;
      ps.forEach(function (p) {
        g.fillStyle = p.c;
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
      });
      g.globalAlpha = 1;
    });
  };

  kinds.snow = function (amb, ctx, o) {
    var ps = [];
    return fx.canvasLoop(amb, ctx, function (g, W, H, t, dt) {
      if (!ps.length) {
        for (var i = 0, n = count('snow', o.density, 30); i < n; i++) {
          ps.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(1.5, 5), v: rnd(40, 110), s: rnd(0, 6.28) });
        }
      }
      g.fillStyle = o.colors[0];
      ps.forEach(function (p) {
        p.y += p.v * dt * o.speed;
        p.x += Math.sin(t * 0.8 + p.s) * 20 * dt;
        if (p.y > H + 6) { p.y = -6; p.x = rnd(0, W); }
        g.globalAlpha = 0.5 + p.r / 10;
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
      });
      g.globalAlpha = 1;
    });
  };

  kinds.bokeh = function (amb, ctx, o) {
    var ps = [];
    return fx.canvasLoop(amb, ctx, function (g, W, H, t, dt) {
      if (!ps.length) {
        for (var i = 0, n = count('bokeh', o.density, 8); i < n; i++) {
          ps.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(40, 150), vx: rnd(-12, 12), vy: rnd(-10, 6), s: rnd(0, 6.28), c: pick(o.colors) });
        }
      }
      ps.forEach(function (p) {
        p.x += p.vx * dt * o.speed; p.y += p.vy * dt * o.speed;
        if (p.x < -p.r) p.x = W + p.r; else if (p.x > W + p.r) p.x = -p.r;
        if (p.y < -p.r) p.y = H + p.r; else if (p.y > H + p.r) p.y = -p.r;
        var gr = g.createRadialGradient(p.x, p.y, 0, p.x, p.y, p.r);
        gr.addColorStop(0, p.c);
        gr.addColorStop(1, 'transparent');
        g.globalAlpha = 0.18 + 0.12 * Math.sin(t * 0.7 * o.speed + p.s);
        g.fillStyle = gr;
        g.beginPath(); g.arc(p.x, p.y, p.r, 0, 6.2832); g.fill();
      });
      g.globalAlpha = 1;
    });
  };

  kinds.stars = function (amb, ctx, o) {
    var ps = [];
    var shoot = null;
    return fx.canvasLoop(amb, ctx, function (g, W, H, t, dt) {
      if (!ps.length) {
        for (var i = 0, n = count('stars', o.density, 60); i < n; i++) {
          ps.push({ x: rnd(0, W), y: rnd(0, H), r: rnd(0.6, 2.4), s: rnd(0, 6.28), f: rnd(0.5, 2), c: pick(o.colors) });
        }
      }
      ps.forEach(function (p) {
        g.globalAlpha = 0.35 + 0.65 * Math.abs(Math.sin(t * p.f * o.speed + p.s));
        g.fillStyle = p.c;
        g.fillRect(p.x - p.r, p.y - p.r, p.r * 2, p.r * 2);
      });
      if (!shoot && Math.random() < dt * 0.25 * o.speed) shoot = { x: rnd(0, W), y: rnd(0, H * 0.4), life: 0 };
      if (shoot) {
        shoot.life += dt;
        var len = 220;
        var x = shoot.x + shoot.life * 900, y = shoot.y + shoot.life * 400;
        var gr = g.createLinearGradient(x, y, x - len, y - len * 0.44);
        gr.addColorStop(0, o.colors[0]);
        gr.addColorStop(1, 'transparent');
        g.globalAlpha = Math.max(0, 1 - shoot.life / 0.9);
        g.strokeStyle = gr; g.lineWidth = 2;
        g.beginPath(); g.moveTo(x, y); g.lineTo(x - len, y - len * 0.44); g.stroke();
        if (shoot.life > 0.9) shoot = null;
      }
      g.globalAlpha = 1;
    });
  };

  // 슬라이드에 들어올 때 한 번 터지고 떨어진다 (다 떨어지면 루프 종료)
  kinds.confetti = function (amb, ctx, o) {
    if (ctx.reduced) return null;
    var ps = null;
    return fx.canvasLoop(amb, ctx, function (g, W, H, t, dt) {
      if (!ps) {
        ps = [];
        var n = count('confetti', o.density, 60);
        for (var i = 0; i < n; i++) {
          var left = i % 2 === 0;
          var ang = (left ? -60 : -120) + rnd(-25, 25);
          var sp = rnd(900, 1700);
          ps.push({
            x: left ? W * 0.15 : W * 0.85, y: H + 10,
            vx: Math.cos(ang * Math.PI / 180) * sp, vy: Math.sin(ang * Math.PI / 180) * sp,
            w: rnd(10, 22), h: rnd(6, 12), a: rnd(0, 6.28), va: rnd(-10, 10), c: pick(o.colors)
          });
        }
      }
      var alive = 0;
      ps.forEach(function (p) {
        p.vy += 1400 * dt; p.vx *= 1 - 1.2 * dt; p.vy *= 1 - 0.6 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.a += p.va * dt;
        if (p.y < H + 40) alive++;
        g.save();
        g.translate(p.x, p.y); g.rotate(p.a);
        g.scale(1, Math.cos(p.a * 1.7));
        g.fillStyle = p.c;
        g.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        g.restore();
      });
      return alive > 0 || t < 0.5;
    });
  };

  /* ── 마우스 시차 ── */
  function parallax(amb, ctx) {
    if (ctx.reduced) return null;
    var x = 0, y = 0, raf = 0;
    amb.style.scale = '1.06';
    function frame() {
      x += (ctx.pointer.x - x) * 0.06;
      y += (ctx.pointer.y - y) * 0.06;
      amb.style.translate = (-x * 36).toFixed(1) + 'px ' + (-y * 24).toFixed(1) + 'px';
      raf = global.requestAnimationFrame(frame);
    }
    raf = global.requestAnimationFrame(frame);
    return function () {
      global.cancelAnimationFrame(raf);
      amb.style.translate = '';
      amb.style.scale = '';
    };
  }

  fx.slide(function (slide, ctx) {
    var amb = slide.querySelector('.sf-ambient');
    if (!amb) return null;
    var kind = amb.getAttribute('data-ambient');
    var o = {
      colors: fx.colors(amb, 'data-ambient-colors', ['#7f5af0', '#2cb67d', '#3da9fc']),
      speed: Math.max(0.1, num(amb.getAttribute('data-ambient-speed'), 1)),
      density: num(amb.getAttribute('data-ambient-density'), 0.5)
    };
    amb.style.setProperty('--sf-amb-speed', String(o.speed));
    amb.classList.add('sf-amb-run');
    var stops = [];
    var h = kinds[kind];
    if (h) stops.push(h(amb, ctx, o));
    if (amb.hasAttribute('data-ambient-parallax')) stops.push(parallax(amb, ctx));
    return function () {
      stops.forEach(function (s) { if (typeof s === 'function') s(); });
      amb.classList.remove('sf-amb-run');
    };
  });
})(typeof window !== 'undefined' ? window : this);

/*!
 * SlideFlow effects — scene3d (3D 배경 장면)
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * ambient 종류 shapes3d(떠다니는 와이어프레임 다면체), particles3d(회전하는 입자 구·원반).
 * three.js 대신 canvas 2D 원근 투영으로 직접 그린다: 내보낸 파일이 수백 KB 커지지 않고,
 * WebGL 이 없는(GPU 없는·소프트웨어 렌더링) PC 에서도 같은 모습으로 동작한다.
 * 근거는 runtime/README.md "3D 효과" 절.
 */
(function (global) {
  'use strict';
  var fx = global.SlideFlowFx;
  if (!fx) return;
  var kinds = (fx.ambientKinds = fx.ambientKinds || {});

  function rnd(a, b) { return a + Math.random() * (b - a); }
  function pick(l) { return l[(Math.random() * l.length) | 0]; }

  var PHI = (1 + Math.sqrt(5)) / 2;
  var SOLIDS = [
    // 정육면체
    [[-1, -1, -1], [1, -1, -1], [-1, 1, -1], [1, 1, -1], [-1, -1, 1], [1, -1, 1], [-1, 1, 1], [1, 1, 1]],
    // 정팔면체
    [[1.4, 0, 0], [-1.4, 0, 0], [0, 1.4, 0], [0, -1.4, 0], [0, 0, 1.4], [0, 0, -1.4]],
    // 정사면체
    [[1, 1, 1], [1, -1, -1], [-1, 1, -1], [-1, -1, 1]],
    // 정이십면체
    [[0, 1, PHI], [0, -1, PHI], [0, 1, -PHI], [0, -1, -PHI], [1, PHI, 0], [-1, PHI, 0], [1, -PHI, 0], [-1, -PHI, 0],
     [PHI, 0, 1], [-PHI, 0, 1], [PHI, 0, -1], [-PHI, 0, -1]].map(function (v) { return [v[0] * 0.8, v[1] * 0.8, v[2] * 0.8]; })
  ].map(function (verts) {
    // 모서리 = 최소 거리인 꼭짓점 쌍
    var d2 = function (a, b) { var x = a[0] - b[0], y = a[1] - b[1], z = a[2] - b[2]; return x * x + y * y + z * z; };
    var min = Infinity, i, j;
    for (i = 0; i < verts.length; i++) for (j = i + 1; j < verts.length; j++) min = Math.min(min, d2(verts[i], verts[j]));
    var edges = [];
    for (i = 0; i < verts.length; i++) for (j = i + 1; j < verts.length; j++) if (d2(verts[i], verts[j]) < min * 1.01) edges.push([i, j]);
    return { v: verts, e: edges };
  });

  function rot(p, ax, ay) {
    var cx = Math.cos(ax), sx = Math.sin(ax), cy = Math.cos(ay), sy = Math.sin(ay);
    var y = p[1] * cx - p[2] * sx, z = p[1] * sx + p[2] * cx;
    var x = p[0] * cy + z * sy;
    return [x, y, -p[0] * sy + z * cy];
  }

  kinds.shapes3d = function (amb, ctx, o) {
    var items = null;
    var cam = { x: 0, y: 0 };
    return fx.canvasLoop(amb, ctx, function (g, W, H, t, dt) {
      var f = H * 1.1;
      if (!items) {
        items = [];
        var n = Math.min(16, 5 + Math.round(o.density * 11));
        for (var i = 0; i < n; i++) {
          items.push({
            s: SOLIDS[i % SOLIDS.length], x: rnd(-3.2, 3.2), y: rnd(-2, 2), z: rnd(4, 11), size: rnd(0.35, 0.8),
            ax: rnd(0, 6), ay: rnd(0, 6), vax: rnd(-0.5, 0.5), vay: rnd(-0.6, 0.6), vy: rnd(0.05, 0.2), c: pick(o.colors)
          });
        }
      }
      cam.x += (ctx.pointer.x * 0.6 - cam.x) * 0.05;
      cam.y += (ctx.pointer.y * 0.4 - cam.y) * 0.05;
      items.sort(function (a, b) { return b.z - a.z; });
      g.lineJoin = 'round';
      items.forEach(function (it) {
        it.ax += it.vax * dt * o.speed;
        it.ay += it.vay * dt * o.speed;
        it.y -= it.vy * dt * o.speed;
        if (it.y < -2.6) it.y = 2.6;
        var pts = it.s.v.map(function (v) {
          var r = rot(v, it.ax, it.ay);
          var z = it.z + r[2] * it.size;
          return [
            W / 2 + ((it.x - cam.x) + r[0] * it.size) * f / z,
            H / 2 + ((it.y - cam.y) + r[1] * it.size) * f / z
          ];
        });
        g.globalAlpha = Math.max(0.15, Math.min(0.9, 1.3 - it.z / 10));
        g.strokeStyle = it.c;
        g.lineWidth = Math.max(1, 14 / it.z);
        g.beginPath();
        it.s.e.forEach(function (e) {
          g.moveTo(pts[e[0]][0], pts[e[0]][1]);
          g.lineTo(pts[e[1]][0], pts[e[1]][1]);
        });
        g.stroke();
      });
      g.globalAlpha = 1;
    });
  };

  kinds.particles3d = function (amb, ctx, o) {
    var pts = null;
    var cam = { x: 0, y: 0 };
    return fx.canvasLoop(amb, ctx, function (g, W, H, t) {
      var f = H * 1.2;
      if (!pts) {
        pts = [];
        var n = Math.min(1400, 300 + Math.round(o.density * 1100));
        for (var i = 0; i < n; i++) {
          var p;
          if (i % 3 === 0) {
            // 원반 (은하 팔)
            var r = rnd(1.8, 3.4), a = rnd(0, 6.2832);
            p = [Math.cos(a) * r, rnd(-0.08, 0.08), Math.sin(a) * r];
          } else {
            // 구 껍질
            var u = rnd(-1, 1), th = rnd(0, 6.2832), s = Math.sqrt(1 - u * u) * 1.4;
            p = [Math.cos(th) * s, u * 1.4, Math.sin(th) * s];
          }
          pts.push({ p: p, c: pick(o.colors) });
        }
      }
      cam.x += (ctx.pointer.y * 0.3 - cam.x) * 0.05;
      cam.y += (ctx.pointer.x * 0.5 - cam.y) * 0.05;
      var ay = t * 0.15 * o.speed + cam.y;
      var ax = 0.35 + cam.x;
      for (var i = 0; i < pts.length; i++) {
        var r = rot(pts[i].p, ax, ay);
        var z = r[2] + 6;
        var sz = Math.max(1, 9 / z);
        g.globalAlpha = Math.max(0.15, Math.min(1, 1.5 - z / 8));
        g.fillStyle = pts[i].c;
        g.fillRect(W / 2 + r[0] * f / z - sz / 2, H / 2 + r[1] * f / z - sz / 2, sz, sz);
      }
      g.globalAlpha = 1;
    });
  };
})(typeof window !== 'undefined' ? window : this);

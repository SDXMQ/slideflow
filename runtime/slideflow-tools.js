/*!
 * SlideFlow presenter tools v0.1.0
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 발표 중 도구. 본 런타임(slideflow-runtime.js)과 같은 MIT 이고 외부 의존성이 없다.
 * 내보낸 HTML 과 에디터 슬라이드 쇼가 같은 코드를 쓴다.
 *
 *   레이저 포인터, 펜·형광펜·지우개(슬라이드마다 잉크 기억), 모든 슬라이드 보기,
 *   검은/흰 화면, 슬라이드 확대, 번호 + Enter 로 이동, 발표자 보기 창(내보낸 HTML).
 *
 * 붙는 방식: 런타임 Deck 이 만들어질 때 window.SlideFlowTools 가 있으면 attach 한다
 * (덱에 data-tools="false" 나 init 옵션 tools:false 면 붙지 않음). 결과는 deck.tools.
 *
 * 마크업 계약 (모두 생략 가능):
 *   .sf-deck: data-tools="false"       도구 끔
 *             data-pen-color="#e11d48" 펜 기본 색
 *             data-laser-color="#ff2020" 레이저 색
 *
 * 단축키 (PowerPoint 와 같게):
 *   Ctrl+L 레이저 · Ctrl+P 펜 · Ctrl+I 형광펜 · Ctrl+E 지우개 · Ctrl+A / Esc 화살표로
 *   E 잉크 모두 지우기 · B / . 검은 화면 · W / , 흰 화면 · G / - 모든 슬라이드 보기
 *   Z 슬라이드 확대 · 숫자 + Enter 그 슬라이드로 · S 발표자 보기 창 (내보낸 HTML)
 *
 * 이벤트: 도구 상태가 바뀌면 덱에서 'sf:tool' (detail = 다른 화면에 그대로 apply 할 수 있는 기록).
 */
(function (global) {
  'use strict';

  var doc = global.document;
  var SVGNS = 'http://www.w3.org/2000/svg';
  var PEN_COLORS = ['#e11d48', '#111827', '#ffffff', '#2563eb', '#16a34a', '#f59e0b'];
  var HL_COLOR = '#ffe600';
  var ERASE_R = 18; // 스테이지 px

  function toArray(l) {
    return Array.prototype.slice.call(l);
  }
  function mk(tag, cls, parent, html) {
    var e = doc.createElement(tag);
    if (cls) e.className = cls;
    if (html) e.innerHTML = html;
    if (parent) parent.appendChild(e);
    return e;
  }
  function safeColor(c, d) {
    return typeof c === 'string' && /^#[0-9a-fA-F]{3,8}$|^(rgb|hsl)a?\([\d\s.,%/-]+\)$|^[a-z]{3,20}$/.test(c) ? c : d;
  }
  function round(n) {
    return Math.round(n * 10) / 10;
  }

  /* 단순한 선 아이콘 (24x24, 이 파일에서 그린 것) */
  function icon(d) {
    return '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' + d + '</svg>';
  }
  var ICON = {
    prev: icon('<path d="M15 5l-7 7 7 7"/>'),
    next: icon('<path d="M9 5l7 7-7 7"/>'),
    pen: icon('<path d="M4 20l1-5L15 5l4 4L9 19z"/><path d="M13 7l4 4"/>'),
    laser: icon('<circle cx="12" cy="12" r="3" fill="currentColor"/><circle cx="12" cy="12" r="8"/>'),
    grid: icon('<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>'),
    zoom: icon('<circle cx="10.5" cy="10.5" r="6.5"/><path d="M20 20l-4.8-4.8"/><path d="M10.5 7.5v6M7.5 10.5h6"/>'),
    screen: icon('<rect x="3" y="4" width="18" height="13" rx="1.5" fill="currentColor"/><path d="M8 21h8"/>'),
    speaker: icon('<rect x="2" y="4" width="13" height="10" rx="1.5"/><path d="M18 7h4M18 11h4M18 15h4M6 19h6"/>'),
    more: icon('<circle cx="5" cy="12" r="1.3" fill="currentColor"/><circle cx="12" cy="12" r="1.3" fill="currentColor"/><circle cx="19" cy="12" r="1.3" fill="currentColor"/>')
  };

  /** 점 목록 → 부드러운 SVG 경로 (중점 사이 2차 곡선) */
  function pathOf(pts) {
    if (!pts.length) return '';
    if (pts.length === 1) {
      var p = pts[0];
      return 'M' + p[0] + ' ' + p[1] + 'l0.01 0';
    }
    var d = 'M' + pts[0][0] + ' ' + pts[0][1];
    for (var i = 1; i < pts.length - 1; i++) {
      var mx = round((pts[i][0] + pts[i + 1][0]) / 2);
      var my = round((pts[i][1] + pts[i + 1][1]) / 2);
      d += 'Q' + pts[i][0] + ' ' + pts[i][1] + ' ' + mx + ' ' + my;
    }
    var l = pts[pts.length - 1];
    return d + 'L' + l[0] + ' ' + l[1];
  }

  function nearStroke(p, s, r) {
    var rr = r + s.width / 2;
    for (var i = 0; i < s.points.length; i++) {
      var a = s.points[i];
      var b = s.points[i + 1] || a;
      var dx = b[0] - a[0];
      var dy = b[1] - a[1];
      var len = dx * dx + dy * dy;
      var t = len ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / len)) : 0;
      var x = a[0] + t * dx - p[0];
      var y = a[1] + t * dy - p[1];
      if (x * x + y * y <= rr * rr) return true;
    }
    return false;
  }

  /** 슬라이드를 끝 상태가 아닌 "보이는 그대로" 복제해 축소 그림으로 (모든 슬라이드 보기·발표자 보기 창) */
  function thumb(section, stageW, stageH, w, ownerDoc, fresh) {
    var od = ownerDoc || doc;
    var box = od.createElement('div');
    box.className = 'sf-tools-thumb';
    var s = w / stageW;
    box.style.width = w + 'px';
    box.style.height = Math.round(stageH * s) + 'px';
    var inner = od.createElement('div');
    inner.className = 'sf-tools-thumb-stage';
    inner.style.width = stageW + 'px';
    inner.style.height = stageH + 'px';
    inner.style.transform = 'scale(' + s + ')';
    var c = od.importNode(section, true);
    c.classList.add('sf-current');
    c.classList.remove('sf-leaving');
    c.style.transform = '';
    c.style.scale = '';
    c.style.zIndex = '';
    c.removeAttribute('aria-hidden');
    toArray(c.querySelectorAll('[id]')).forEach(function (n) { n.removeAttribute('id'); });
    toArray(c.querySelectorAll('video,audio')).forEach(function (m) {
      m.removeAttribute('autoplay');
      m.removeAttribute('data-sf-autoplay');
      m.setAttribute('preload', 'none');
    });
    toArray(c.querySelectorAll('iframe,script')).forEach(function (n) { n.remove(); });
    if (fresh) {
      // 아직 아무 단계도 재생하지 않은 상태: 등장 대기 요소는 숨기고 퇴장한 요소는 다시 보인다
      toArray(c.querySelectorAll('.sf-el.sf-gone')).forEach(function (n) { n.classList.remove('sf-gone'); });
    } else if (fresh === null) {
      // 모든 슬라이드 보기: 모든 요소를 보여 준다
      toArray(c.querySelectorAll('.sf-el')).forEach(function (n) { n.classList.remove('sf-pending', 'sf-gone'); });
    }
    inner.appendChild(c);
    box.appendChild(inner);
    return box;
  }

  function Tools(deck, root, opts) {
    var self = this;
    opts = opts || {};
    var stage = root.querySelector(':scope > .sf-stage');
    var penColor = safeColor(root.getAttribute('data-pen-color'), PEN_COLORS[0]);
    var laserColor = safeColor(root.getAttribute('data-laser-color'), '#ff2020');
    var mode = 'arrow'; // arrow | laser | pen | highlighter | eraser | zoom
    var blankColor = null; // 'black' | 'white' | null
    var digits = '';
    var digitTimer = 0;
    var gesture = null;
    var zoomed = null; // { slide }
    var overview = null;
    var speaker = null;
    var cleanups = [];
    var liveRaf = 0;
    var mirror = !!opts.mirror; // 다른 창이 조종하는 화면 (입력 없음)

    function listen(t, type, fn, o) {
      t.addEventListener(type, fn, o);
      cleanups.push(function () { t.removeEventListener(type, fn, o); });
    }
    function emit(detail) {
      root.dispatchEvent(new CustomEvent('sf:tool', { detail: detail, bubbles: true }));
    }
    function slides() {
      return deck.slides ? deck.slides() : toArray(stage.querySelectorAll(':scope > .sf-slide'));
    }
    function current() {
      return slides()[deck.state().index] || null;
    }
    /** 스테이지 크기 (논리 px: units 모드에서는 화면 px 를 배율로 나눈다) */
    function stageSize() {
      var k = root.getAttribute('data-scale-mode') === 'units' ? deck.state().scale || 1 : 1;
      return { w: (stage.offsetWidth || 1920) / k, h: (stage.offsetHeight || 1080) / k };
    }
    /** 화면 좌표 → 스테이지(슬라이드) px */
    function toStage(e) {
      var r = stage.getBoundingClientRect();
      var sz = stageSize();
      return [round(((e.clientX - r.left) * sz.w) / (r.width || 1)), round(((e.clientY - r.top) * sz.h) / (r.height || 1))];
    }
    function fromStage(p) {
      var r = stage.getBoundingClientRect();
      var rr = root.getBoundingClientRect();
      var sz = stageSize();
      return [r.left - rr.left + (p[0] * r.width) / sz.w, r.top - rr.top + (p[1] * r.height) / sz.h];
    }

    /* ── 화면 위 층 ── */
    var layer = mk('div', 'sf-tools-layer', root);
    layer.setAttribute('data-noadvance', '');
    var laser = mk('div', 'sf-laser', root);
    laser.style.setProperty('--sf-laser', laserColor);
    var blank = mk('div', 'sf-blank', root);
    blank.setAttribute('data-noadvance', '');
    var jump = mk('div', 'sf-jump', root);

    /* ── 잉크 ── */
    function inkOf(slide) {
      if (!slide.__sfInk) slide.__sfInk = [];
      return slide.__sfInk;
    }
    function inkSvg(slide) {
      var svg = slide.querySelector(':scope > svg.sf-tools-ink');
      if (!svg) {
        svg = doc.createElementNS(SVGNS, 'svg');
        svg.setAttribute('class', 'sf-tools-ink');
        svg.setAttribute('aria-hidden', 'true');
        svg.setAttribute('preserveAspectRatio', 'none');
        slide.appendChild(svg);
      }
      var sz = stageSize();
      var vb = '0 0 ' + round(sz.w) + ' ' + round(sz.h);
      if (svg.getAttribute('viewBox') !== vb) svg.setAttribute('viewBox', vb);
      return svg;
    }
    function drawPath(slide, s) {
      var p = doc.createElementNS(SVGNS, 'path');
      p.setAttribute('d', pathOf(s.points));
      p.setAttribute('fill', 'none');
      p.setAttribute('stroke', s.color);
      p.setAttribute('stroke-width', String(s.width));
      p.setAttribute('stroke-linecap', s.tool === 'highlighter' ? 'butt' : 'round');
      p.setAttribute('stroke-linejoin', 'round');
      if (s.tool === 'highlighter') {
        p.setAttribute('opacity', '0.45');
        p.setAttribute('class', 'sf-tools-ink-hl');
      }
      inkSvg(slide).appendChild(p);
      return p;
    }
    function addStroke(slide, s) {
      s.el = drawPath(slide, s);
      inkOf(slide).push(s);
    }
    function removeStroke(slide, s) {
      var list = inkOf(slide);
      var i = list.indexOf(s);
      if (i >= 0) list.splice(i, 1);
      if (s.el && s.el.parentNode) s.el.parentNode.removeChild(s.el);
    }
    function clearInk(slide) {
      inkOf(slide).slice().forEach(function (s) { removeStroke(slide, s); });
    }
    function plain(s) {
      return { tool: s.tool, color: s.color, width: s.width, points: s.points };
    }
    function slideIndexOf(slide) {
      return slides().indexOf(slide);
    }
    var livePath = null;
    function showLive(slide, s) {
      if (!slide) return;
      if (!livePath || livePath.parentNode !== inkSvg(slide)) {
        if (livePath && livePath.parentNode) livePath.parentNode.removeChild(livePath);
        livePath = s ? drawPath(slide, s) : null;
      }
      if (livePath && s) livePath.setAttribute('d', pathOf(s.points));
    }
    function dropLive() {
      if (livePath && livePath.parentNode) livePath.parentNode.removeChild(livePath);
      livePath = null;
    }

    /* ── 모드 ── */
    function setMode(m) {
      if (m === mode) m = 'arrow';
      if (['arrow', 'laser', 'pen', 'highlighter', 'eraser', 'zoom'].indexOf(m) < 0) m = 'arrow';
      mode = m;
      root.setAttribute('data-sf-tool', m);
      layer.style.pointerEvents = m === 'arrow' ? 'none' : 'auto';
      if (m !== 'laser') {
        laser.style.display = 'none';
        if (!mirror) emit({ type: 'laser', at: null });
      }
      syncToolbar();
    }

    function onDown(e) {
      if (mirror || e.button !== 0) return;
      var slide = current();
      if (!slide) return;
      e.preventDefault();
      e.stopPropagation();
      var p = toStage(e);
      if (mode === 'pen' || mode === 'highlighter') {
        try { layer.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
        var hl = mode === 'highlighter';
        gesture = { kind: 'draw', slide: slide, s: { tool: mode, color: hl ? HL_COLOR : penColor, width: hl ? 26 : 5, points: [p] } };
        showLive(slide, gesture.s);
      } else if (mode === 'eraser') {
        try { layer.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
        gesture = { kind: 'erase', slide: slide };
        eraseAt(slide, p);
      } else if (mode === 'zoom') {
        toggleZoom(slide, p);
      }
    }
    function onMove(e) {
      if (mirror) return;
      if (mode === 'laser') {
        var q = toStage(e);
        placeLaser(q);
        emit({ type: 'laser', at: q });
        return;
      }
      if (!gesture) return;
      var evs = e.getCoalescedEvents ? e.getCoalescedEvents() : [];
      var pts = (evs.length ? evs : [e]).map(toStage);
      if (gesture.kind === 'erase') {
        pts.forEach(function (p) { eraseAt(gesture.slide, p); });
        return;
      }
      var list = gesture.s.points;
      pts.forEach(function (p) {
        var l = list[list.length - 1];
        if (Math.abs(p[0] - l[0]) + Math.abs(p[1] - l[1]) >= 2) list.push(p);
      });
      if (!liveRaf) {
        liveRaf = requestAnimationFrame(function () {
          liveRaf = 0;
          if (!gesture || gesture.kind !== 'draw') return;
          showLive(gesture.slide, gesture.s);
          emit({ type: 'ink-live', slide: slideIndexOf(gesture.slide), stroke: plain(gesture.s) });
        });
      }
    }
    function onUp() {
      var g = gesture;
      gesture = null;
      if (!g) return;
      if (g.kind === 'draw') {
        dropLive();
        addStroke(g.slide, g.s);
        emit({ type: 'ink-add', slide: slideIndexOf(g.slide), stroke: plain(g.s) });
      }
    }
    function eraseAt(slide, p) {
      inkOf(slide).slice().forEach(function (s) {
        if (nearStroke(p, s, ERASE_R)) {
          var idx = inkOf(slide).indexOf(s);
          removeStroke(slide, s);
          emit({ type: 'ink-remove', slide: slideIndexOf(slide), index: idx });
        }
      });
    }
    function placeLaser(q) {
      if (!q) {
        laser.style.display = 'none';
        return;
      }
      var xy = fromStage(q);
      laser.style.display = 'block';
      laser.style.transform = 'translate(' + xy[0] + 'px,' + xy[1] + 'px)';
    }
    listen(layer, 'pointerdown', onDown);
    listen(layer, 'pointermove', onMove);
    listen(layer, 'pointerup', onUp);
    listen(layer, 'pointercancel', onUp);
    listen(layer, 'pointerleave', function () {
      if (mode === 'laser') {
        laser.style.display = 'none';
        emit({ type: 'laser', at: null });
      }
    });
    listen(layer, 'click', function (e) { e.stopPropagation(); });
    listen(layer, 'contextmenu', function (e) {
      e.preventDefault();
      e.stopPropagation();
      setMode('arrow');
    });

    /* ── 확대 ── */
    function toggleZoom(slide, p, quiet) {
      if (zoomed) {
        unzoom(quiet);
        return;
      }
      zoomed = { slide: slide };
      var sz = stageSize();
      slide.style.transformOrigin = round((p[0] / sz.w) * 100) + '% ' + round((p[1] / sz.h) * 100) + '%';
      slide.style.transition = 'scale .35s ease';
      slide.style.scale = '2';
      root.classList.add('sf-zoomed');
      if (!quiet) emit({ type: 'zoom', at: p });
    }
    function unzoom(quiet) {
      if (!zoomed) return;
      var s = zoomed.slide;
      zoomed = null;
      s.style.scale = '';
      root.classList.remove('sf-zoomed');
      setTimeout(function () {
        if (zoomed && zoomed.slide === s) return;
        s.style.transformOrigin = '';
        s.style.transition = '';
      }, 400);
      if (!quiet) emit({ type: 'zoom', at: null });
    }

    /* ── 검은/흰 화면 ── */
    function setBlank(c, quiet) {
      blankColor = c === 'black' || c === 'white' ? c : null;
      blank.className = 'sf-blank' + (blankColor ? ' sf-blank-' + blankColor : '');
      if (!quiet) emit({ type: 'blank', color: blankColor });
      syncToolbar();
    }

    /* ── 모든 슬라이드 보기 ── */
    function openOverview() {
      if (overview || mirror) return;
      unzoom();
      var list = slides();
      var sz = stageSize();
      var cur = deck.state().index;
      var box = mk('div', 'sf-overview', root);
      box.setAttribute('data-noadvance', '');
      box.setAttribute('role', 'dialog');
      box.setAttribute('aria-label', '모든 슬라이드');
      var head = mk('div', 'sf-overview-head', box);
      mk('span', '', head).textContent = '모든 슬라이드 (' + list.length + ')';
      var close = mk('button', 'sf-tools-btn', head);
      close.type = 'button';
      close.textContent = '닫기 (Esc)';
      close.addEventListener('click', closeOverview);
      var grid = mk('div', 'sf-overview-grid', box);
      var cols = Math.max(2, Math.min(6, Math.floor((root.clientWidth - 48) / 300)));
      var w = Math.floor((root.clientWidth - 48 - (cols - 1) * 20) / cols) - 12;
      grid.style.gridTemplateColumns = 'repeat(' + cols + ', 1fr)';
      var cells = list.map(function (slide, i) {
        var cell = mk('button', 'sf-overview-cell' + (i === cur ? ' is-current' : ''), grid);
        cell.type = 'button';
        cell.appendChild(thumb(slide, sz.w, sz.h, w, doc, null));
        mk('span', 'sf-overview-num', cell).textContent = String(i + 1);
        cell.addEventListener('click', function (e) {
          e.stopPropagation();
          closeOverview();
          deck.goTo(i);
        });
        return cell;
      });
      overview = { box: box, cells: cells, focus: cur, cols: cols };
      if (cells[cur]) {
        cells[cur].focus();
        if (cells[cur].scrollIntoView) cells[cur].scrollIntoView({ block: 'center' });
      }
      syncToolbar();
    }
    function closeOverview() {
      if (!overview) return;
      overview.box.parentNode.removeChild(overview.box);
      overview = null;
      root.focus();
      syncToolbar();
    }
    function moveOverview(d) {
      var o = overview;
      o.focus = Math.max(0, Math.min(o.cells.length - 1, o.focus + d));
      o.cells[o.focus].focus();
    }

    /* ── 번호 + Enter ── */
    function showDigits() {
      jump.textContent = digits ? digits + ' 번 슬라이드' : '';
      jump.style.display = digits ? 'block' : 'none';
      clearTimeout(digitTimer);
      if (digits) digitTimer = setTimeout(function () { digits = ''; showDigits(); }, 2500);
    }

    /* ── 도구 모음 ── */
    var bar = null;
    var barTimer = 0;
    var menu = null;
    var btns = {};
    function button(parent, key, title, onClick) {
      var b = mk('button', 'sf-tools-btn', parent, ICON[key]);
      b.type = 'button';
      b.title = title;
      b.setAttribute('aria-label', title);
      b.addEventListener('click', function (e) {
        e.stopPropagation();
        onClick(b);
      });
      btns[key] = b;
      return b;
    }
    function closeMenu() {
      if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
      menu = null;
    }
    function openMenu(anchor, items) {
      closeMenu();
      menu = mk('div', 'sf-tools-menu', root);
      menu.setAttribute('data-noadvance', '');
      items.forEach(function (it) {
        if (it.colors) {
          var row = mk('div', 'sf-tools-colors', menu);
          it.colors.forEach(function (c) {
            var sw = mk('button', 'sf-tools-swatch' + (c === penColor ? ' is-on' : ''), row);
            sw.type = 'button';
            sw.style.background = c;
            sw.title = c;
            sw.addEventListener('click', function (e) {
              e.stopPropagation();
              penColor = c;
              setMode('pen');
              closeMenu();
            });
          });
          return;
        }
        var b = mk('button', 'sf-tools-item' + (it.on ? ' is-on' : ''), menu);
        b.type = 'button';
        b.textContent = it.label;
        if (it.key) mk('kbd', '', b).textContent = it.key;
        b.addEventListener('click', function (e) {
          e.stopPropagation();
          closeMenu();
          it.run();
        });
      });
      var r = anchor.getBoundingClientRect();
      var rr = root.getBoundingClientRect();
      menu.style.left = r.left - rr.left + 'px';
      menu.style.bottom = rr.bottom - r.top + 8 + 'px';
    }
    function syncToolbar() {
      if (!bar) return;
      var on = function (k, v) { if (btns[k]) btns[k].classList.toggle('is-on', !!v); };
      on('pen', mode === 'pen' || mode === 'highlighter' || mode === 'eraser');
      on('laser', mode === 'laser');
      on('zoom', mode === 'zoom' || !!zoomed);
      on('grid', !!overview);
      on('screen', !!blankColor);
    }
    function poke() {
      if (!bar) return;
      bar.classList.add('is-shown');
      clearTimeout(barTimer);
      barTimer = setTimeout(function () {
        if (!menu && !bar.matches(':hover')) bar.classList.remove('is-shown');
      }, 2600);
    }
    if (opts.toolbar !== false && !mirror) {
      bar = mk('div', 'sf-toolbar', root);
      bar.setAttribute('data-noadvance', '');
      button(bar, 'prev', '이전 (←)', function () { deck.prev(); });
      button(bar, 'next', '다음 (→)', function () { deck.next(); });
      button(bar, 'pen', '펜과 레이저 도구', function (b) {
        openMenu(b, [
          { label: '레이저 포인터', key: 'Ctrl+L', on: mode === 'laser', run: function () { setMode('laser'); } },
          { label: '펜', key: 'Ctrl+P', on: mode === 'pen', run: function () { setMode('pen'); } },
          { label: '형광펜', key: 'Ctrl+I', on: mode === 'highlighter', run: function () { setMode('highlighter'); } },
          { label: '지우개', key: 'Ctrl+E', on: mode === 'eraser', run: function () { setMode('eraser'); } },
          { label: '슬라이드의 잉크 모두 지우기', key: 'E', run: function () { self.clearSlide(); } },
          { label: '화살표 (도구 끄기)', key: 'Esc', on: mode === 'arrow', run: function () { setMode('arrow'); } },
          { colors: PEN_COLORS }
        ]);
      });
      button(bar, 'laser', '레이저 포인터 (Ctrl+L)', function () { setMode('laser'); });
      button(bar, 'grid', '모든 슬라이드 보기 (G)', function () { overview ? closeOverview() : openOverview(); });
      button(bar, 'zoom', '슬라이드 확대 (Z)', function () { zoomed ? unzoom() : setMode('zoom'); });
      button(bar, 'screen', '검은/흰 화면', function (b) {
        openMenu(b, [
          { label: '검은 화면', key: 'B', on: blankColor === 'black', run: function () { setBlank(blankColor === 'black' ? null : 'black'); } },
          { label: '흰 화면', key: 'W', on: blankColor === 'white', run: function () { setBlank(blankColor === 'white' ? null : 'white'); } }
        ]);
      });
      if (opts.speakerView !== false) button(bar, 'speaker', '발표자 보기 창 (S)', function () { self.openSpeakerView(); });
      listen(root, 'pointermove', poke);
      listen(root, 'pointerdown', function (e) {
        if (menu && !menu.contains(e.target)) closeMenu();
        poke();
      });
    }

    /* ── 키보드 ── */
    function handleKey(e) {
      if (e.defaultPrevented || mirror) return false;
      var k = e.key;
      var ctrl = e.ctrlKey || e.metaKey;
      if (overview) {
        if (k === 'Escape' || k === 'g' || k === 'G' || k === '-') closeOverview();
        else if (k === 'ArrowRight') moveOverview(1);
        else if (k === 'ArrowLeft') moveOverview(-1);
        else if (k === 'ArrowDown') moveOverview(overview.cols);
        else if (k === 'ArrowUp') moveOverview(-overview.cols);
        else if (k === 'Enter' || k === ' ') {
          var i = overview.focus;
          closeOverview();
          deck.goTo(i);
        } else if (k === 'Home') moveOverview(-1e6);
        else if (k === 'End') moveOverview(1e6);
        else return k !== 'Tab';
        return true;
      }
      if (blankColor && !ctrl && !e.altKey && ['Shift', 'Control', 'Alt', 'Meta'].indexOf(k) < 0) {
        // 검은/흰 화면에서는 어떤 키든 원래 화면으로 (같은 키는 다른 색으로 바꾸지 않고 끈다)
        if ((k === 'w' || k === 'W' || k === ',') && blankColor === 'black') setBlank('white');
        else if ((k === 'b' || k === 'B' || k === '.') && blankColor === 'white') setBlank('black');
        else setBlank(null);
        return true;
      }
      if (ctrl && !e.altKey) {
        var map = { l: 'laser', p: 'pen', i: 'highlighter', e: 'eraser', a: 'arrow' };
        var m = map[k.toLowerCase()];
        if (!m) return false;
        setMode(m === mode ? 'arrow' : m);
        return true;
      }
      if (e.altKey) return false;
      if (/^[0-9]$/.test(k)) {
        if (digits.length < 4) digits += k;
        showDigits();
        return true;
      }
      if (k === 'Enter' && digits) {
        var n = parseInt(digits, 10) - 1;
        digits = '';
        showDigits();
        if (n >= 0) deck.goTo(Math.min(n, slides().length - 1));
        return true;
      }
      if (k === 'Backspace' && digits) {
        digits = digits.slice(0, -1);
        showDigits();
        return true;
      }
      switch (k) {
        case 'b': case 'B': case '.':
          setBlank('black');
          return true;
        case 'w': case 'W': case ',':
          setBlank('white');
          return true;
        case 'g': case 'G': case '-':
          openOverview();
          return true;
        case 'e': case 'E':
          self.clearSlide();
          return true;
        case 'z': case 'Z':
          if (zoomed) unzoom();
          else setMode('zoom');
          return true;
        case 's': case 'S':
          if (opts.speakerView === false) return false;
          self.openSpeakerView();
          return true;
        case 'Escape':
          if (menu) closeMenu();
          else if (zoomed) unzoom();
          else if (mode !== 'arrow') setMode('arrow');
          else return false;
          return true;
      }
      return false;
    }
    if (opts.keyboard && !mirror) {
      listen(doc, 'keydown', function (e) {
        var t = e.target;
        if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
        var focused = doc.activeElement && doc.activeElement !== doc.body ? doc.activeElement : null;
        if (focused ? !root.contains(focused) && focused.closest && focused.closest('.sf-deck') : doc.querySelectorAll('.sf-deck').length > 1) return;
        if (handleKey(e)) {
          e.preventDefault();
          e.stopPropagation();
        }
      }, true);
    }

    /* 슬라이드가 바뀌면 확대·진행 중 획을 정리 */
    listen(root, 'sf:slidechange', function () {
      unzoom(true);
      gesture = null;
      dropLive();
      if (speaker) speaker.update();
    });
    listen(root, 'sf:step', function () {
      if (speaker) speaker.update();
    });
    listen(root, 'sf:layout', function () {
      slides().forEach(function (s) { if (s.querySelector(':scope > svg.sf-tools-ink')) inkSvg(s); });
    });

    /* ── 발표자 보기 창 (내보낸 HTML: 같은 출처의 새 창을 이 창이 직접 그린다) ── */
    this.openSpeakerView = function () {
      if (speaker && !speaker.win.closed) {
        speaker.win.focus();
        return;
      }
      var win = global.open('', 'sf-speaker', 'width=1200,height=760');
      if (!win) return;
      speaker = speakerView(win);
    };

    function speakerView(win) {
      var d = win.document;
      d.open();
      d.write('<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><title>발표자 보기</title></head><body class="sf-speaker"></body></html>');
      d.close();
      toArray(doc.querySelectorAll('style, link[rel="stylesheet"]')).forEach(function (n) {
        d.head.appendChild(d.importNode(n, true));
      });
      var body = d.body;
      var wrap = d.createElement('div');
      wrap.className = 'sf-sp';
      wrap.innerHTML =
        '<div class="sf-sp-top"><span class="sf-sp-timer">00:00</span>' +
        '<button type="button" data-act="pause">일시 정지</button><button type="button" data-act="reset">다시 시작</button>' +
        '<span class="sf-sp-clock"></span></div>' +
        '<div class="sf-sp-main"><div class="sf-sp-cur"><div class="sf-sp-label">현재 슬라이드</div><div class="sf-sp-slot" data-slot="cur"></div></div>' +
        '<div class="sf-sp-side"><div class="sf-sp-label">다음 슬라이드</div><div class="sf-sp-slot" data-slot="next"></div>' +
        '<div class="sf-sp-label">노트 <button type="button" data-act="smaller" title="노트 글자 작게">가−</button><button type="button" data-act="bigger" title="노트 글자 크게">가+</button></div>' +
        '<div class="sf-sp-notes"></div></div></div>' +
        '<div class="sf-sp-nav"><button type="button" data-act="prev">◀ 이전</button><span class="sf-sp-pos"></span>' +
        '<button type="button" data-act="next">다음 ▶</button><button type="button" data-act="black">검은 화면</button>' +
        '<button type="button" data-act="grid">모든 슬라이드</button></div>';
      body.appendChild(wrap);
      var q = function (s) { return wrap.querySelector(s); };
      var notesSize = parseFloat(readPref('sf-notes-size')) || 22;
      var elapsed = 0;
      var running = true;
      var timerEl = q('.sf-sp-timer');
      var clockEl = q('.sf-sp-clock');
      var tick = setInterval(function () {
        if (win.closed) {
          clearInterval(tick);
          return;
        }
        if (running) elapsed++;
        timerEl.textContent = mmss(elapsed);
        clockEl.textContent = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      }, 1000);
      clockEl.textContent = new Date().toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
      var notes = q('.sf-sp-notes');
      notes.style.fontSize = notesSize + 'px';
      wrap.addEventListener('click', function (e) {
        var b = e.target.closest && e.target.closest('[data-act]');
        if (!b) return;
        var act = b.getAttribute('data-act');
        if (act === 'pause') {
          running = !running;
          b.textContent = running ? '일시 정지' : '계속';
        } else if (act === 'reset') elapsed = 0;
        else if (act === 'smaller' || act === 'bigger') {
          notesSize = Math.max(12, Math.min(64, notesSize + (act === 'bigger' ? 4 : -4)));
          notes.style.fontSize = notesSize + 'px';
          writePref('sf-notes-size', String(notesSize));
        } else if (act === 'prev') deck.prev();
        else if (act === 'next') deck.next();
        else if (act === 'black') setBlank(blankColor ? null : 'black');
        else if (act === 'grid') {
          global.focus();
          openOverview();
        }
      });
      d.addEventListener('keydown', function (e) {
        var k = e.key;
        if (['ArrowRight', 'ArrowDown', 'PageDown', ' ', 'Enter'].indexOf(k) >= 0) deck.next();
        else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].indexOf(k) >= 0) deck.prev();
        else if (k === 'Home') deck.first();
        else if (k === 'End') deck.last();
        else if (!handleKey(e)) return;
        e.preventDefault();
      });
      var unload = function () { if (!win.closed) win.close(); };
      global.addEventListener('beforeunload', unload);
      cleanups.push(function () {
        global.removeEventListener('beforeunload', unload);
        unload();
      });
      var api = {
        win: win,
        update: function () {
          if (win.closed) return;
          var list = slides();
          var st = deck.state();
          var sz = stageSize();
          var slotCur = q('[data-slot="cur"]');
          var slotNext = q('[data-slot="next"]');
          var wCur = Math.max(200, slotCur.clientWidth || 640);
          var wNext = Math.max(160, slotNext.clientWidth || 320);
          slotCur.innerHTML = '';
          slotNext.innerHTML = '';
          if (list[st.index]) slotCur.appendChild(thumb(list[st.index], sz.w, sz.h, wCur, d, false));
          var nx = list[st.index + 1];
          if (nx) slotNext.appendChild(thumb(nx, sz.w, sz.h, wNext, d, true));
          else slotNext.textContent = '쇼의 끝';
          var n = list[st.index] && list[st.index].querySelector('.sf-notes');
          notes.textContent = n && n.textContent.trim() ? n.textContent : '노트 없음';
          q('.sf-sp-pos').textContent = '슬라이드 ' + (st.index + 1) + ' / ' + list.length;
        }
      };
      win.addEventListener('resize', function () { api.update(); });
      // 애니메이션이 끝난 뒤 상태를 한 번 더 그린다
      var later = function () { setTimeout(api.update, 60); setTimeout(api.update, 1200); };
      root.addEventListener('sf:step', later);
      root.addEventListener('sf:slidechange', later);
      cleanups.push(function () {
        root.removeEventListener('sf:step', later);
        root.removeEventListener('sf:slidechange', later);
      });
      setTimeout(api.update, 0);
      return api;
    }

    /* ── 공개 API ── */
    this.mode = function () { return mode; };
    this.setMode = setMode;
    this.setPenColor = function (c) { penColor = safeColor(c, penColor); };
    this.blank = function (c) { setBlank(c === undefined ? (blankColor ? null : 'black') : c); };
    this.blankColor = function () { return blankColor; };
    this.openOverview = openOverview;
    this.closeOverview = closeOverview;
    this.isOverview = function () { return !!overview; };
    this.handleKey = handleKey;
    this.clearSlide = function () {
      var s = current();
      if (!s || !inkOf(s).length) return;
      clearInk(s);
      emit({ type: 'ink-clear', slide: slideIndexOf(s) });
    };
    this.clearAll = function () {
      slides().forEach(clearInk);
      emit({ type: 'ink-clear', slide: -1 });
    };
    this.hasInk = function () {
      return slides().some(function (s) { return inkOf(s).length > 0; });
    };
    /** 잉크 목록 { slideId, strokes:[{tool,color,width,points}] } (스테이지 px) */
    this.ink = function () {
      return slides()
        .map(function (s) { return { slideId: s.getAttribute('data-slide-id'), strokes: inkOf(s).map(plain) }; })
        .filter(function (x) { return x.strokes.length; });
    };
    /** 다른 화면(두 번째 모니터 창)에서 온 'sf:tool' 기록을 그대로 반영한다 */
    this.apply = function (ev) {
      if (!ev || typeof ev !== 'object') return;
      var list = slides();
      var slide = typeof ev.slide === 'number' ? list[ev.slide] : null;
      var clean = function (s) {
        return {
          tool: s.tool === 'highlighter' ? 'highlighter' : 'pen',
          color: safeColor(s.color, PEN_COLORS[0]),
          width: Math.max(1, Math.min(80, +s.width || 5)),
          points: (Array.isArray(s.points) ? s.points : []).filter(function (p) { return Array.isArray(p) && isFinite(p[0]) && isFinite(p[1]); }).map(function (p) { return [+p[0], +p[1]]; })
        };
      };
      switch (ev.type) {
        case 'laser':
          placeLaser(Array.isArray(ev.at) ? ev.at : null);
          break;
        case 'ink-live':
          if (slide && ev.stroke) showLive(slide, clean(ev.stroke));
          break;
        case 'ink-add':
          dropLive();
          if (slide && ev.stroke) addStroke(slide, clean(ev.stroke));
          break;
        case 'ink-remove':
          if (slide && inkOf(slide)[ev.index]) removeStroke(slide, inkOf(slide)[ev.index]);
          break;
        case 'ink-clear':
          if (ev.slide === -1) list.forEach(clearInk);
          else if (slide) clearInk(slide);
          break;
        case 'blank':
          setBlank(ev.color, true);
          break;
        case 'zoom':
          var cur = current();
          if (Array.isArray(ev.at) && cur) {
            unzoom(true);
            toggleZoom(cur, ev.at, true);
          } else unzoom(true);
          break;
      }
    };
    this.destroy = function () {
      closeOverview();
      closeMenu();
      cleanups.forEach(function (fn) { fn(); });
      cleanups = [];
      [layer, laser, blank, jump, bar].forEach(function (n) { if (n && n.parentNode) n.parentNode.removeChild(n); });
      slides().forEach(function (s) {
        var svg = s.querySelector(':scope > svg.sf-tools-ink');
        if (svg) svg.parentNode.removeChild(svg);
        delete s.__sfInk;
      });
    };
    setMode('arrow');
  }

  function mmss(sec) {
    var m = Math.floor(sec / 60);
    var s = sec % 60;
    return (m < 10 ? '0' : '') + m + ':' + (s < 10 ? '0' : '') + s;
  }
  function readPref(k) {
    try { return global.localStorage.getItem(k); } catch (e) { return null; }
  }
  function writePref(k, v) {
    try { global.localStorage.setItem(k, v); } catch (e) { /* 저장소 없음 */ }
  }

  global.SlideFlowTools = {
    version: '0.1.0',
    attach: function (deck, root, opts) { return new Tools(deck, root, opts); },
    pathOf: pathOf,
    thumb: thumb
  };
  // 런타임보다 늦게 실렸으면 이미 만들어진 덱에 붙인다
  if (doc) {
    toArray(doc.querySelectorAll('.sf-deck')).forEach(function (el) {
      var d = el.__slideflow;
      if (d && !d.tools && el.getAttribute('data-tools') !== 'false') d.tools = new Tools(d, el, { keyboard: el.getAttribute('data-keyboard') !== 'false' });
    });
  }
})(typeof window !== 'undefined' ? window : this);

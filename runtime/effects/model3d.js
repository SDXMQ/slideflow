/*!
 * SlideFlow effects — model3d
 * SPDX-License-Identifier: MIT
 * Copyright (c) 2026 SlideFlow contributors. See runtime/LICENSE.
 *
 * 3D 모델 요소(.sf-model3d)를 슬라이드 쇼에서 그린다. 덱이 3D 모델을 쓸 때만 내보내기에 들어간다.
 *  - 읽는 형식: glTF 바이너리(.glb), glTF JSON(버퍼가 data URI), OBJ, STL(바이너리·텍스트)
 *  - 그리기: WebGL 1 (램버트 조명, 기본색·기본색 텍스처)
 *  - GPU 없는 PC(<html class="sf-lowfx">)나 WebGL 이 없으면 캔버스 2D 로 면을 깊이 순으로 칠한다
 *    (삼각형 40,000개 이하). 그보다 크거나 읽지 못하면 요소 안의 정지 그림이 그대로 남는다.
 *  - 저절로 돌기(data-spin, 초당 도), 끌어서 돌려 보기(data-interactive)
 *
 * 모델 바이트는 덱 뒤 <source class="sf-model-src" data-asset-id src="data:..."> 에 한 번만 있다.
 * 에디터는 window.SlideFlowModel3D 로 같은 렌더러를 써서 정지 그림과 미리보기를 만든다.
 */
(function (global) {
  'use strict';
  if (global.SlideFlowModel3D) return;

  var SOFT_MAX_TRIS = 40000;
  var DEG = Math.PI / 180;

  /* ── 행렬 (열 우선 4×4) ─────────────────────────── */
  function ident() { var m = new Float32Array(16); m[0] = m[5] = m[10] = m[15] = 1; return m; }
  function mul(a, b) {
    var o = new Float32Array(16);
    for (var c = 0; c < 4; c++) for (var r = 0; r < 4; r++) {
      var s = 0;
      for (var k = 0; k < 4; k++) s += a[k * 4 + r] * b[c * 4 + k];
      o[c * 4 + r] = s;
    }
    return o;
  }
  function fromTRS(t, q, s) {
    t = t || [0, 0, 0]; q = q || [0, 0, 0, 1]; s = s || [1, 1, 1];
    var x = q[0], y = q[1], z = q[2], w = q[3];
    var m = new Float32Array(16);
    m[0] = (1 - 2 * (y * y + z * z)) * s[0]; m[1] = (2 * (x * y + z * w)) * s[0]; m[2] = (2 * (x * z - y * w)) * s[0];
    m[4] = (2 * (x * y - z * w)) * s[1]; m[5] = (1 - 2 * (x * x + z * z)) * s[1]; m[6] = (2 * (y * z + x * w)) * s[1];
    m[8] = (2 * (x * z + y * w)) * s[2]; m[9] = (2 * (y * z - x * w)) * s[2]; m[10] = (1 - 2 * (x * x + y * y)) * s[2];
    m[12] = t[0]; m[13] = t[1]; m[14] = t[2]; m[15] = 1;
    return m;
  }
  function rotation(yaw, pitch) {
    var cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    // rotX(pitch) * rotY(yaw)
    var m = ident();
    m[0] = cy; m[1] = sp * sy; m[2] = -cp * sy;
    m[4] = 0; m[5] = cp; m[6] = sp;
    m[8] = sy; m[9] = -sp * cy; m[10] = cp * cy;
    return m;
  }
  function perspective(fovy, aspect, near, far) {
    var f = 1 / Math.tan(fovy / 2), m = new Float32Array(16);
    m[0] = f / aspect; m[5] = f; m[10] = (far + near) / (near - far); m[11] = -1; m[14] = (2 * far * near) / (near - far);
    return m;
  }
  /** 화면 비율에 맞춰 반지름 1 구가 꼭 들어가는 카메라 거리 */
  function camera(aspect, zoom) {
    var fovy = 30 * DEG;
    var fovMin = aspect < 1 ? 2 * Math.atan(Math.tan(fovy / 2) * aspect) : fovy;
    var dist = 1.04 / Math.sin(fovMin / 2) / Math.max(zoom, 0.05);
    return { fovy: fovy, dist: dist };
  }

  /* ── 바이트 읽기 ─────────────────────────────────── */
  function dataUriBytes(uri) {
    var comma = uri.indexOf(',');
    var meta = uri.slice(5, comma);
    var body = uri.slice(comma + 1);
    if (/;base64/i.test(meta)) {
      var bin = global.atob(body), out = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
      return out;
    }
    return new TextEncoder().encode(decodeURIComponent(body));
  }
  function loadBytes(src) {
    if (/^data:/i.test(src)) return Promise.resolve(dataUriBytes(src));
    return fetch(src).then(function (r) { return r.arrayBuffer(); }).then(function (b) { return new Uint8Array(b); });
  }

  /* ── 형식별 파서 → { meshes: [{ pos, nrm, uv, idx, color, image }] } ── */
  var COMP = { 5120: [1, 'getInt8', 127], 5121: [1, 'getUint8', 255], 5122: [2, 'getInt16', 32767], 5123: [2, 'getUint16', 65535], 5125: [4, 'getUint32', 0], 5126: [4, 'getFloat32', 0] };
  var NCOMP = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4, MAT4: 16 };

  function parseGltf(bytes) {
    var json, bin = null;
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    if (bytes.length >= 20 && dv.getUint32(0, true) === 0x46546c67) {
      var len = Math.min(dv.getUint32(8, true), bytes.length), off = 12;
      while (off + 8 <= len) {
        var clen = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
        var chunk = bytes.subarray(off + 8, off + 8 + clen);
        if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(chunk));
        else if (type === 0x004e4942) bin = chunk;
        off += 8 + clen;
      }
    } else {
      json = JSON.parse(new TextDecoder().decode(bytes));
    }
    if (!json) throw new Error('glTF JSON 없음');
    var req = json.extensionsRequired || [];
    if (req.indexOf('KHR_draco_mesh_compression') >= 0 || req.indexOf('EXT_meshopt_compression') >= 0) {
      throw new Error('압축된 glTF 는 지원하지 않음');
    }
    var buffers = (json.buffers || []).map(function (b, i) {
      if (b.uri && /^data:/i.test(b.uri)) return dataUriBytes(b.uri);
      if (!b.uri && i === 0 && bin) return bin;
      return null;
    });
    function view(i) {
      var bv = json.bufferViews[i], buf = buffers[bv.buffer];
      if (!buf) throw new Error('외부 버퍼는 지원하지 않음');
      return { bytes: buf.subarray(bv.byteOffset || 0, (bv.byteOffset || 0) + bv.byteLength), stride: bv.byteStride || 0 };
    }
    function accessor(i, asIndex) {
      var a = json.accessors[i], n = NCOMP[a.type], comp = COMP[a.componentType];
      var count = a.count, out = asIndex ? new Uint32Array(count * n) : new Float32Array(count * n);
      if (a.bufferView == null) return { data: out, n: n };
      var v = view(a.bufferView);
      var d = new DataView(v.bytes.buffer, v.bytes.byteOffset + (a.byteOffset || 0));
      var stride = v.stride || comp[0] * n, get = comp[1], norm = a.normalized && comp[2];
      for (var k = 0; k < count; k++) for (var j = 0; j < n; j++) {
        var x = d[get](k * stride + j * comp[0], true);
        out[k * n + j] = norm ? Math.max(x / comp[2], -1) : x;
      }
      return { data: out, n: n };
    }
    function imageOf(texIndex) {
      if (texIndex == null || !json.textures || !json.textures[texIndex]) return null;
      var src = json.textures[texIndex].source;
      var img = json.images && json.images[src];
      if (!img) return null;
      var data, mime = img.mimeType || 'image/png';
      if (img.bufferView != null) data = view(img.bufferView).bytes;
      else if (img.uri && /^data:/i.test(img.uri)) data = dataUriBytes(img.uri);
      else return null;
      return { bytes: data, mime: mime };
    }
    var meshes = [];
    function visit(ni, parent) {
      var node = json.nodes[ni];
      var local = node.matrix ? new Float32Array(node.matrix) : fromTRS(node.translation, node.rotation, node.scale);
      var world = mul(parent, local);
      if (node.mesh != null) {
        (json.meshes[node.mesh].primitives || []).forEach(function (p) {
          if (p.mode != null && p.mode !== 4) return;
          if (p.attributes.POSITION == null) return;
          var pos = accessor(p.attributes.POSITION).data;
          var nrm = p.attributes.NORMAL != null ? accessor(p.attributes.NORMAL).data : null;
          var uv = p.attributes.TEXCOORD_0 != null ? accessor(p.attributes.TEXCOORD_0).data : null;
          var idx = p.indices != null ? accessor(p.indices, true).data : null;
          var mat = p.material != null && json.materials ? json.materials[p.material] : null;
          var pbr = (mat && mat.pbrMetallicRoughness) || {};
          var color = pbr.baseColorFactor || [0.8, 0.8, 0.82, 1];
          var tex = pbr.baseColorTexture ? imageOf(pbr.baseColorTexture.index) : null;
          meshes.push(transformMesh({ pos: pos, nrm: nrm, uv: tex ? uv : null, idx: idx, color: color, texture: tex, hasColor: !!mat, twoSided: !!(mat && mat.doubleSided) }, world));
        });
      }
      (node.children || []).forEach(function (c) { visit(c, world); });
    }
    var scene = json.scenes && json.scenes[json.scene || 0];
    var roots = scene ? scene.nodes : (json.nodes || []).map(function (_, i) { return i; });
    (roots || []).forEach(function (r) { visit(r, ident()); });
    return meshes;
  }

  function transformMesh(m, w) {
    var p = m.pos, n = m.nrm;
    for (var i = 0; i < p.length; i += 3) {
      var x = p[i], y = p[i + 1], z = p[i + 2];
      p[i] = w[0] * x + w[4] * y + w[8] * z + w[12];
      p[i + 1] = w[1] * x + w[5] * y + w[9] * z + w[13];
      p[i + 2] = w[2] * x + w[6] * y + w[10] * z + w[14];
      if (n) {
        var a = n[i], b = n[i + 1], c = n[i + 2];
        var nx = w[0] * a + w[4] * b + w[8] * c, ny = w[1] * a + w[5] * b + w[9] * c, nz = w[2] * a + w[6] * b + w[10] * c;
        var l = Math.hypot(nx, ny, nz) || 1;
        n[i] = nx / l; n[i + 1] = ny / l; n[i + 2] = nz / l;
      }
    }
    return m;
  }

  function parseObj(text) {
    var v = [], vt = [], vn = [], pos = [], uv = [], nrm = [], anyN = false, anyT = false;
    var lines = text.split('\n');
    function at(list, s, size) {
      var i = parseInt(s, 10);
      if (!isFinite(i)) return null;
      i = i < 0 ? list.length / size + i : i - 1;
      return i * size;
    }
    for (var li = 0; li < lines.length; li++) {
      var t = lines[li].trim().split(/\s+/);
      if (t[0] === 'v') v.push(+t[1], +t[2], +t[3]);
      else if (t[0] === 'vt') vt.push(+t[1], +(t[2] || 0));
      else if (t[0] === 'vn') vn.push(+t[1], +t[2], +t[3]);
      else if (t[0] === 'f') {
        var corners = t.slice(1).filter(Boolean).map(function (c) { return c.split('/'); });
        for (var k = 1; k + 1 < corners.length; k++) {
          [corners[0], corners[k], corners[k + 1]].forEach(function (c) {
            var pi = at(v, c[0], 3);
            pos.push(v[pi], v[pi + 1], v[pi + 2]);
            var ti = c[1] ? at(vt, c[1], 2) : null;
            if (ti != null && ti < vt.length) { uv.push(vt[ti], vt[ti + 1]); anyT = true; } else uv.push(0, 0);
            var ni = c[2] ? at(vn, c[2], 3) : null;
            if (ni != null && ni < vn.length) { nrm.push(vn[ni], vn[ni + 1], vn[ni + 2]); anyN = true; } else nrm.push(0, 0, 0);
          });
        }
      }
    }
    void anyT;
    return [{ pos: new Float32Array(pos), nrm: anyN ? new Float32Array(nrm) : null, uv: null, idx: null, color: [0.8, 0.8, 0.82, 1], texture: null, hasColor: false }];
  }

  function parseStl(bytes) {
    var dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    var pos = [];
    var n = bytes.length >= 84 ? dv.getUint32(80, true) : 0;
    if (bytes.length >= 84 && 84 + n * 50 === bytes.length) {
      for (var i = 0; i < n; i++) {
        var o = 84 + i * 50 + 12;
        for (var k = 0; k < 9; k++) pos.push(dv.getFloat32(o + k * 4, true));
      }
    } else {
      var re = /vertex\s+(\S+)\s+(\S+)\s+(\S+)/g, m, text = new TextDecoder().decode(bytes);
      while ((m = re.exec(text))) pos.push(+m[1], +m[2], +m[3]);
    }
    return [{ pos: new Float32Array(pos), nrm: null, uv: null, idx: null, color: [0.8, 0.8, 0.82, 1], texture: null, hasColor: false }];
  }

  /** 법선이 없으면 면 법선을 정점에 모은다 (색인 있으면 부드럽게, 없으면 각진 면) */
  function ensureNormals(m) {
    if (m.nrm) return;
    var p = m.pos, n = new Float32Array(p.length), idx = m.idx;
    var tris = idx ? idx.length / 3 : p.length / 9;
    for (var t = 0; t < tris; t++) {
      var a = (idx ? idx[t * 3] : t * 3) * 3, b = (idx ? idx[t * 3 + 1] : t * 3 + 1) * 3, c = (idx ? idx[t * 3 + 2] : t * 3 + 2) * 3;
      var ux = p[b] - p[a], uy = p[b + 1] - p[a + 1], uz = p[b + 2] - p[a + 2];
      var vx = p[c] - p[a], vy = p[c + 1] - p[a + 1], vz = p[c + 2] - p[a + 2];
      var nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
      [a, b, c].forEach(function (q) { n[q] += nx; n[q + 1] += ny; n[q + 2] += nz; });
    }
    for (var i = 0; i < n.length; i += 3) {
      var l = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= l; n[i + 1] /= l; n[i + 2] /= l;
    }
    m.nrm = n;
  }

  function decodeImage(tex) {
    if (!tex) return Promise.resolve(null);
    var blob = new Blob([tex.bytes], { type: tex.mime });
    if (global.createImageBitmap) return global.createImageBitmap(blob).catch(function () { return null; });
    return new Promise(function (res) {
      var url = URL.createObjectURL(blob), img = new Image();
      img.onload = function () { URL.revokeObjectURL(url); res(img); };
      img.onerror = function () { URL.revokeObjectURL(url); res(null); };
      img.src = url;
    });
  }

  /** 바이트 → 장면 (가운데로 옮기고 반지름 1로 맞춤) */
  function parse(bytes, mime) {
    var kind = String(mime || '').toLowerCase();
    var head = new TextDecoder().decode(bytes.subarray(0, 80)).trim();
    var meshes;
    if (/stl/.test(kind) || (!/gltf|obj/.test(kind) && /^solid\b/.test(head) && !/^\{/.test(head))) meshes = parseStl(bytes);
    else if (/obj/.test(kind)) meshes = parseObj(new TextDecoder().decode(bytes));
    else meshes = parseGltf(bytes);
    meshes = meshes.filter(function (m) { return m.pos.length >= 9; });
    if (!meshes.length) return Promise.reject(new Error('그릴 면이 없음'));
    var min = [Infinity, Infinity, Infinity], max = [-Infinity, -Infinity, -Infinity];
    meshes.forEach(function (m) {
      for (var i = 0; i < m.pos.length; i += 3) for (var k = 0; k < 3; k++) {
        var x = m.pos[i + k];
        if (x < min[k]) min[k] = x;
        if (x > max[k]) max[k] = x;
      }
    });
    var c = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    var r = Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 || 1;
    var tris = 0;
    meshes.forEach(function (m) {
      for (var i = 0; i < m.pos.length; i += 3) for (var k = 0; k < 3; k++) m.pos[i + k] = (m.pos[i + k] - c[k]) / r;
      ensureNormals(m);
      tris += (m.idx ? m.idx.length : m.pos.length / 3) / 3;
    });
    return Promise.all(meshes.map(function (m) { return decodeImage(m.texture); })).then(function (imgs) {
      meshes.forEach(function (m, i) { m.image = imgs[i]; if (!m.image) m.uv = null; });
      return { meshes: meshes, tris: tris };
    });
  }

  function hexColor(hex) {
    var m = /^#?([0-9a-f]{6})/i.exec(hex || '');
    if (!m) return null;
    var v = parseInt(m[1], 16);
    return [((v >> 16) & 255) / 255, ((v >> 8) & 255) / 255, (v & 255) / 255, 1];
  }
  function meshColor(m, opts) {
    return !m.hasColor && opts.color ? hexColor(opts.color) || m.color : m.color;
  }

  /* ── WebGL ───────────────────────────────────────── */
  var VS = 'attribute vec3 p;attribute vec3 n;attribute vec2 t;uniform mat4 mvp;uniform mat4 rot;varying vec3 vn;varying vec2 vt;' +
    'void main(){vn=(rot*vec4(n,0.0)).xyz;vt=t;gl_Position=mvp*vec4(p,1.0);}';
  var FS = 'precision mediump float;varying vec3 vn;varying vec2 vt;uniform vec4 col;uniform sampler2D tex;uniform float useTex;' +
    'void main(){vec3 N=normalize(vn);if(!gl_FrontFacing)N=-N;' +
    'float d=max(dot(N,normalize(vec3(-0.4,0.7,0.6))),0.0)*0.75+max(dot(N,normalize(vec3(0.6,0.1,0.8))),0.0)*0.25;' +
    'vec4 base=col*mix(vec4(1.0),texture2D(tex,vt),useTex);gl_FragColor=vec4(base.rgb*(0.32+d),base.a);}';

  function potCanvas(img) {
    var w = 1, h = 1;
    while (w < Math.min(img.width, 2048)) w *= 2;
    while (h < Math.min(img.height, 2048)) h *= 2;
    var c = document.createElement('canvas');
    c.width = w; c.height = h;
    c.getContext('2d').drawImage(img, 0, 0, w, h);
    return c;
  }

  function webglView(canvas, scene, opts, preserve) {
    var gl = canvas.getContext('webgl', { alpha: true, antialias: true, premultipliedAlpha: true, preserveDrawingBuffer: !!preserve });
    if (!gl) return null;
    canvas.__sfGl = true;
    function sh(type, src) {
      var s = gl.createShader(type);
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    }
    var prog = gl.createProgram();
    gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return null;
    var loc = {
      p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), t: gl.getAttribLocation(prog, 't'),
      mvp: gl.getUniformLocation(prog, 'mvp'), rot: gl.getUniformLocation(prog, 'rot'), col: gl.getUniformLocation(prog, 'col'),
      tex: gl.getUniformLocation(prog, 'tex'), useTex: gl.getUniformLocation(prog, 'useTex')
    };
    var uintExt = gl.getExtension('OES_element_index_uint');
    var white = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, white);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([255, 255, 255, 255]));
    var objs = [];
    var parts = scene.meshes.map(function (m) {
      function buf(target, data) {
        var b = gl.createBuffer();
        gl.bindBuffer(target, b);
        gl.bufferData(target, data, gl.STATIC_DRAW);
        objs.push(b);
        return b;
      }
      var idx = m.idx, count = m.pos.length / 3, type = null, ib = null;
      if (idx) {
        var big = count > 65535;
        if (big && !uintExt) {
          idx = null; // 아래에서 펼친다
        } else {
          ib = buf(gl.ELEMENT_ARRAY_BUFFER, big ? new Uint32Array(idx) : new Uint16Array(idx));
          type = big ? gl.UNSIGNED_INT : gl.UNSIGNED_SHORT;
          count = idx.length;
        }
      }
      var pos = m.pos, nrm = m.nrm, uv = m.uv;
      if (m.idx && !idx) {
        var e = expand(m);
        pos = e.pos; nrm = e.nrm; uv = e.uv; count = pos.length / 3;
      }
      var tex = null;
      if (m.image && uv) {
        tex = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, tex);
        gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, potCanvas(m.image));
        gl.generateMipmap(gl.TEXTURE_2D);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      }
      return {
        pb: buf(gl.ARRAY_BUFFER, pos), nb: buf(gl.ARRAY_BUFFER, nrm), tb: uv ? buf(gl.ARRAY_BUFFER, uv) : null,
        ib: ib, type: type, count: count, color: meshColor(m, opts), tex: tex
      };
    });
    gl.enable(gl.DEPTH_TEST);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    return {
      kind: 'webgl',
      draw: function (yaw, pitch, zoom) {
        var w = canvas.width, h = canvas.height;
        gl.viewport(0, 0, w, h);
        gl.clearColor(0, 0, 0, 0);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.useProgram(prog);
        var aspect = w / Math.max(h, 1), cam = camera(aspect, zoom);
        var rot = rotation(yaw * DEG, pitch * DEG);
        var view = ident(); view[14] = -cam.dist;
        var mvp = mul(perspective(cam.fovy, aspect, Math.max(cam.dist - 2, 0.01), cam.dist + 2), mul(view, rot));
        gl.uniformMatrix4fv(loc.mvp, false, mvp);
        gl.uniformMatrix4fv(loc.rot, false, rot);
        gl.uniform1i(loc.tex, 0);
        parts.forEach(function (pt) {
          gl.bindBuffer(gl.ARRAY_BUFFER, pt.pb);
          gl.enableVertexAttribArray(loc.p);
          gl.vertexAttribPointer(loc.p, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ARRAY_BUFFER, pt.nb);
          gl.enableVertexAttribArray(loc.n);
          gl.vertexAttribPointer(loc.n, 3, gl.FLOAT, false, 0, 0);
          if (pt.tb && loc.t >= 0) {
            gl.bindBuffer(gl.ARRAY_BUFFER, pt.tb);
            gl.enableVertexAttribArray(loc.t);
            gl.vertexAttribPointer(loc.t, 2, gl.FLOAT, false, 0, 0);
          } else if (loc.t >= 0) {
            gl.disableVertexAttribArray(loc.t);
            gl.vertexAttrib2f(loc.t, 0, 0);
          }
          gl.activeTexture(gl.TEXTURE0);
          gl.bindTexture(gl.TEXTURE_2D, pt.tex || white);
          gl.uniform1f(loc.useTex, pt.tex ? 1 : 0);
          var c = pt.color;
          gl.uniform4f(loc.col, c[0] * c[3], c[1] * c[3], c[2] * c[3], c[3]);
          if (pt.ib) {
            gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pt.ib);
            gl.drawElements(gl.TRIANGLES, pt.count, pt.type, 0);
          } else {
            gl.drawArrays(gl.TRIANGLES, 0, pt.count);
          }
        });
      },
      dispose: function () {
        objs.forEach(function (b) { gl.deleteBuffer(b); });
        var lose = gl.getExtension('WEBGL_lose_context');
        if (lose) lose.loseContext();
      }
    };
  }

  function expand(m) {
    var idx = m.idx, pos = new Float32Array(idx.length * 3), nrm = new Float32Array(idx.length * 3), uv = m.uv ? new Float32Array(idx.length * 2) : null;
    for (var i = 0; i < idx.length; i++) {
      var j = idx[i];
      pos[i * 3] = m.pos[j * 3]; pos[i * 3 + 1] = m.pos[j * 3 + 1]; pos[i * 3 + 2] = m.pos[j * 3 + 2];
      nrm[i * 3] = m.nrm[j * 3]; nrm[i * 3 + 1] = m.nrm[j * 3 + 1]; nrm[i * 3 + 2] = m.nrm[j * 3 + 2];
      if (uv) { uv[i * 2] = m.uv[j * 2]; uv[i * 2 + 1] = m.uv[j * 2 + 1]; }
    }
    return { pos: pos, nrm: nrm, uv: uv };
  }

  /* ── 캔버스 2D (GPU 없는 PC) ─────────────────────── */
  function averageColor(img) {
    try {
      var c = document.createElement('canvas');
      c.width = c.height = 1;
      var g = c.getContext('2d');
      g.drawImage(img, 0, 0, 1, 1);
      var d = g.getImageData(0, 0, 1, 1).data;
      return [d[0] / 255, d[1] / 255, d[2] / 255];
    } catch (e) {
      return [1, 1, 1];
    }
  }

  function softView(canvas, scene, opts) {
    if (scene.tris > SOFT_MAX_TRIS) return null;
    var g = canvas.getContext('2d');
    if (!g) return null;
    // 삼각형 목록: 정점 9개 + 색
    var tris = [];
    scene.meshes.forEach(function (m) {
      var c = meshColor(m, opts);
      if (m.image) {
        var a = averageColor(m.image);
        c = [c[0] * a[0], c[1] * a[1], c[2] * a[2], c[3]];
      }
      var n = m.idx ? m.idx.length : m.pos.length / 3, own = [], vol = 0;
      for (var i = 0; i < n; i += 3) {
        var t = new Float32Array(9);
        for (var k = 0; k < 3; k++) {
          var j = (m.idx ? m.idx[i + k] : i + k) * 3;
          t[k * 3] = m.pos[j]; t[k * 3 + 1] = m.pos[j + 1]; t[k * 3 + 2] = m.pos[j + 2];
        }
        // 부호 있는 부피: 음수면 면 방향이 안쪽으로 감긴 모델
        vol += t[0] * (t[4] * t[8] - t[5] * t[7]) - t[1] * (t[3] * t[8] - t[5] * t[6]) + t[2] * (t[3] * t[7] - t[4] * t[6]);
        own.push({ v: t, c: c, z: 0, s: 0, two: !!m.twoSided });
      }
      if (vol < 0) {
        own.forEach(function (t) {
          var v = t.v;
          for (var k = 0; k < 3; k++) { var x = v[3 + k]; v[3 + k] = v[6 + k]; v[6 + k] = x; }
        });
      }
      tris = tris.concat(own);
    });
    var L1 = norm3([-0.4, 0.7, 0.6]), L2 = norm3([0.6, 0.1, 0.8]);
    var scr = new Float32Array(9);
    return {
      kind: 'soft',
      draw: function (yaw, pitch, zoom) {
        var w = canvas.width, h = canvas.height;
        g.clearRect(0, 0, w, h);
        var r = rotation(yaw * DEG, pitch * DEG), cam = camera(w / Math.max(h, 1), zoom);
        var f = (h / 2) / Math.tan(cam.fovy / 2);
        var list = [];
        for (var i = 0; i < tris.length; i++) {
          var t = tris[i], v = t.v, zs = 0, ok = true;
          var q = [];
          for (var k = 0; k < 3; k++) {
            var x = v[k * 3], y = v[k * 3 + 1], z = v[k * 3 + 2];
            var rx = r[0] * x + r[4] * y + r[8] * z, ry = r[1] * x + r[5] * y + r[9] * z, rz = r[2] * x + r[6] * y + r[10] * z;
            var depth = cam.dist - rz;
            if (depth < 0.01) { ok = false; break; }
            q.push(rx, ry, rz);
            zs += depth;
          }
          if (!ok) continue;
          var ux = q[3] - q[0], uy = q[4] - q[1], uz = q[5] - q[2], vx = q[6] - q[0], vy = q[7] - q[1], vz = q[8] - q[2];
          var n = norm3([uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx]);
          // 뒷면: 한쪽 면 재질이면 그리지 않는다 (깊이 정렬만으로는 겹침이 틀리기 쉽다)
          if (dot3(n, [-q[0], -q[1], cam.dist - q[2]]) < 0) {
            if (!t.two) continue;
            n = [-n[0], -n[1], -n[2]];
          }
          t.s = 0.32 + Math.max(dot3(n, L1), 0) * 0.75 + Math.max(dot3(n, L2), 0) * 0.25;
          t.z = zs;
          t.q = q;
          list.push(t);
        }
        list.sort(function (a, b) { return b.z - a.z; });
        for (var j = 0; j < list.length; j++) {
          var tt = list[j], qq = tt.q;
          for (var m = 0; m < 3; m++) {
            var d = cam.dist - qq[m * 3 + 2];
            scr[m * 2] = w / 2 + (qq[m * 3] * f) / d;
            scr[m * 2 + 1] = h / 2 - (qq[m * 3 + 1] * f) / d;
          }
          var c = tt.c, s = tt.s;
          var fill = 'rgba(' + Math.min(255, c[0] * s * 255 | 0) + ',' + Math.min(255, c[1] * s * 255 | 0) + ',' + Math.min(255, c[2] * s * 255 | 0) + ',' + c[3] + ')';
          g.fillStyle = fill;
          g.strokeStyle = fill;
          g.lineWidth = 0.6;
          g.beginPath();
          g.moveTo(scr[0], scr[1]);
          g.lineTo(scr[2], scr[3]);
          g.lineTo(scr[4], scr[5]);
          g.closePath();
          g.fill();
          g.stroke();
        }
      },
      dispose: function () { tris = []; }
    };
  }
  function norm3(v) { var l = Math.hypot(v[0], v[1], v[2]) || 1; return [v[0] / l, v[1] / l, v[2] / l]; }
  function dot3(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }

  function lowFx() {
    return !!(global.document && global.document.documentElement.classList.contains('sf-lowfx'));
  }

  /**
   * canvas 에 그리는 보기. GPU 가 있으면 WebGL, 없거나 실패하면 2D. 둘 다 안 되면 null.
   * WebGL 을 잡았다 실패한 캔버스는 2D 로 못 쓰므로 새 캔버스로 바꿔 돌려준다 → { view, canvas }.
   */
  function createView(canvas, scene, opts, preserve) {
    opts = opts || {};
    var v = null;
    if (!lowFx() && !opts.software) {
      try { v = webglView(canvas, scene, opts, preserve); } catch (e) { v = null; }
    }
    if (!v && canvas.__sfGl) {
      var fresh = canvas.ownerDocument.createElement('canvas');
      fresh.className = canvas.className;
      fresh.width = canvas.width;
      fresh.height = canvas.height;
      if (canvas.parentNode) canvas.parentNode.replaceChild(fresh, canvas);
      canvas = fresh;
    }
    if (!v) v = softView(canvas, scene, opts);
    return v ? { view: v, canvas: canvas } : null;
  }

  var cache = {};
  function sceneFor(id, src, mime) {
    if (!cache[id]) cache[id] = loadBytes(src).then(function (b) { return parse(b, mime); });
    return cache[id];
  }

  /** 정지 그림 (PNG Blob). 에디터가 모델을 넣거나 보기를 바꿀 때 쓴다. */
  function poster(bytes, mime, opts, w, h) {
    return parse(bytes, mime).then(function (scene) {
      var c = document.createElement('canvas');
      c.width = w; c.height = h;
      var made = createView(c, scene, opts, true);
      if (!made) throw new Error('그릴 수 없는 모델');
      var v = made.view;
      c = made.canvas;
      v.draw(opts.yaw || 0, opts.pitch || 0, opts.zoom || 1);
      return new Promise(function (res, rej) {
        c.toBlob(function (b) { v.dispose(); if (b) res(b); else rej(new Error('그림 만들기 실패')); }, 'image/png');
      });
    });
  }

  /** 끌어서 돌리기. state = { yaw, pitch }. 끌었으면 그 뒤 click 을 덱으로 보내지 않는다. */
  function dragRotate(target, state, onChange) {
    var drag = null, moved = false;
    function down(e) {
      if (e.button !== 0) return;
      drag = { x: e.clientX, y: e.clientY, yaw: state.yaw, pitch: state.pitch };
      moved = false;
      try { target.setPointerCapture(e.pointerId); } catch (err) { /* 무시 */ }
      e.stopPropagation();
    }
    function move(e) {
      if (!drag) return;
      var dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (Math.abs(dx) + Math.abs(dy) > 3) moved = true;
      state.yaw = drag.yaw + dx * 0.5;
      state.pitch = Math.max(-89, Math.min(89, drag.pitch + dy * 0.4));
      if (onChange) onChange(state);
    }
    function up() { drag = null; }
    function click(e) { if (moved) { e.stopPropagation(); e.preventDefault(); } moved = false; }
    target.addEventListener('pointerdown', down);
    target.addEventListener('pointermove', move);
    target.addEventListener('pointerup', up);
    target.addEventListener('pointercancel', up);
    target.addEventListener('click', click);
    return function () {
      target.removeEventListener('pointerdown', down);
      target.removeEventListener('pointermove', move);
      target.removeEventListener('pointerup', up);
      target.removeEventListener('pointercancel', up);
      target.removeEventListener('click', click);
    };
  }

  function num(v, d) { var n = parseFloat(v); return isFinite(n) ? n : d; }

  /** 요소 하나를 살린다. 돌려주는 함수로 멈춘다. */
  function mount(el, reduced) {
    var id = el.getAttribute('data-model');
    var doc = el.ownerDocument;
    var src = null;
    var list = doc.querySelectorAll('.sf-model-src');
    for (var i = 0; i < list.length; i++) if (list[i].getAttribute('data-asset-id') === id) src = list[i];
    if (!src) return function () {};
    var state = { yaw: num(el.getAttribute('data-yaw'), 30), pitch: num(el.getAttribute('data-pitch'), 15) };
    var zoom = num(el.getAttribute('data-zoom'), 1);
    var spin = reduced ? 0 : num(el.getAttribute('data-spin'), 0);
    var opts = { color: el.getAttribute('data-color') };
    var stopped = false, raf = 0, view = null, canvas = null, unDrag = null, last = 0;
    sceneFor(id, src.getAttribute('src'), src.getAttribute('type')).then(function (scene) {
      if (stopped) return;
      canvas = doc.createElement('canvas');
      canvas.className = 'sf-model-canvas';
      el.appendChild(canvas);
      fit();
      var made = createView(canvas, scene, opts, false);
      if (!made) { canvas.remove(); canvas = null; return; }
      view = made.view;
      canvas = made.canvas;
      el.classList.add('sf-model-live');
      if (el.getAttribute('data-interactive') === 'true') {
        el.classList.add('sf-model-drag');
        unDrag = dragRotate(canvas, state, null);
      }
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }).catch(function (e) {
      if (global.console) global.console.warn('[slideflow] 3D 모델을 그리지 못해 정지 그림을 씁니다:', e && e.message);
    });
    function fit() {
      var r = el.getBoundingClientRect();
      var dpr = Math.min(global.devicePixelRatio || 1, 2);
      var w = Math.max(1, Math.round(r.width * dpr)), h = Math.max(1, Math.round(r.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; return true; }
      return false;
    }
    var drawn = '';
    function frame(now) {
      if (stopped) return;
      // 2D 대체 그리기는 무거우므로 초당 20장 정도로
      if (view.kind === 'soft' && now - last < 45) { raf = requestAnimationFrame(frame); return; }
      var dt = Math.min((now - last) / 1000, 0.1);
      last = now;
      if (spin) state.yaw += spin * dt;
      var key = state.yaw + ',' + state.pitch;
      if (fit() || key !== drawn) {
        view.draw(state.yaw, state.pitch, zoom);
        drawn = key;
      }
      raf = requestAnimationFrame(frame);
    }
    return function () {
      stopped = true;
      cancelAnimationFrame(raf);
      if (unDrag) unDrag();
      if (view) view.dispose();
      if (canvas) canvas.remove();
      el.classList.remove('sf-model-live', 'sf-model-drag');
    };
  }

  global.SlideFlowModel3D = { parse: parse, createView: createView, poster: poster, dragRotate: dragRotate, mount: mount };

  if (global.SlideFlowFx) {
    global.SlideFlowFx.element('.sf-model3d', function (el, ctx) { return mount(el, ctx.reduced); });
  }
})(typeof window !== 'undefined' ? window : this);

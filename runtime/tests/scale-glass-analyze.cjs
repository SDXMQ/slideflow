// SlideFlow §7 검증: scale-glass-capture.cjs 결과를 참조(native) 렌더와 비교한다.
// SPDX-License-Identifier: MIT
//
// 사용법: node scale-glass-analyze.cjs <캡처폴더> [확대 비교 이미지를 저장할 폴더]
// 의존성 없음 (PNG 는 node:zlib 로 직접 읽고 쓴다. 8비트 RGB/RGBA, 비인터레이스 — 크롬 스크린샷 형식).
// 지표 (영역별, 스테이지 좌표로 정의 → 장치 픽셀로 환산)
//   mae   : 참조와의 평균 절대 오차 (0-255, 낮을수록 참조와 같음)
//   sharp : 평균 그래디언트 크기 / 참조의 값 (1.0 = 참조만큼 선명, <1 흐림, >1 과선명·계단)
'use strict';
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const REGIONS = {
  // 이름: [x, y, w, h] 스테이지 px
  A_text: [160, 250, 680, 160], // 정수 좌표 글래스 카드 위 18px 본문
  B_text: [1020, 250, 740, 160], // 소수 좌표 글래스 카드 위 18px 본문
  A_blur: [200, 430, 600, 110], // 카드 A 안쪽 backdrop 블러 면
  A_edge: [100, 100, 160, 160], // 카드 A 왼쪽 위 모서리 (테두리·블러 경계)
  B_edge: [1640, 420, 180, 160], // 카드 B 오른쪽 아래 모서리 (소수 좌표)
  D_rot: [690, 620, 580, 360], // 회전된 글래스 카드
  plain: [1340, 640, 460, 70], // 글래스 없는 16px 텍스트
  lines: [120, 780, 480, 200] // 1px/4px 선 패턴 (모아레)
};

// ---------- PNG ----------

/** PNG → { width, height, data: Float32Array(RGB) } */
function load(file) {
  const buf = fs.readFileSync(file);
  let pos = 8;
  let width = 0, height = 0, bitDepth = 0, colorType = 0, interlace = 0;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const type = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (type === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      bitDepth = body[8];
      colorType = body[9];
      interlace = body[12];
    } else if (type === 'IDAT') idat.push(body);
    else if (type === 'IEND') break;
    pos += 12 + len;
  }
  const channels = { 2: 3, 6: 4 }[colorType];
  if (bitDepth !== 8 || !channels || interlace) throw new Error(`${file}: 8비트 RGB/RGBA 비인터레이스 PNG 만 지원`);
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const stride = width * channels;
  const px = Buffer.alloc(stride * height);
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = raw.subarray(y * (stride + 1) + 1, (y + 1) * (stride + 1));
    const out = px.subarray(y * stride, (y + 1) * stride);
    const prev = y ? px.subarray((y - 1) * stride, y * stride) : null;
    for (let i = 0; i < stride; i++) {
      const a = i >= channels ? out[i - channels] : 0;
      const b = prev ? prev[i] : 0;
      const c = prev && i >= channels ? prev[i - channels] : 0;
      let v = src[i];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      out[i] = v & 255;
    }
  }
  const data = new Float32Array(width * height * 3);
  for (let i = 0, j = 0; i < width * height; i++, j += channels) {
    data[i * 3] = px[j];
    data[i * 3 + 1] = px[j + 1];
    data[i * 3 + 2] = px[j + 2];
  }
  return { width, height, data };
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(b) {
  let c = 0xffffffff;
  for (const x of b) c = CRC_TABLE[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function chunk(type, body) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(body.length);
  const tb = Buffer.concat([Buffer.from(type, 'latin1'), body]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(tb));
  return Buffer.concat([len, tb, crc]);
}
/** RGB 이미지 → PNG 파일 */
function savePng(file, img) {
  const stride = img.width * 3;
  const raw = Buffer.alloc((stride + 1) * img.height);
  for (let y = 0; y < img.height; y++)
    for (let i = 0; i < stride; i++) raw[y * (stride + 1) + 1 + i] = Math.max(0, Math.min(255, Math.round(img.data[y * stride + i])));
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(img.width, 0);
  ihdr.writeUInt32BE(img.height, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  fs.writeFileSync(file, Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]));
}

// ---------- 이미지 연산 ----------

function crop(img, x0, y0, w, h) {
  w = Math.max(0, Math.min(w, img.width - x0));
  h = Math.max(0, Math.min(h, img.height - y0));
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++) data.set(img.data.subarray(((y0 + y) * img.width + x0) * 3, ((y0 + y) * img.width + x0 + w) * 3), y * w * 3);
  return { width: w, height: h, data };
}

const gray = (img, x, y) => {
  const i = (y * img.width + x) * 3;
  return (img.data[i] + img.data[i + 1] + img.data[i + 2]) / 3;
};

/** numpy 판과 같은 정의: |dx| + |dy| (마지막 행·열 제외) 의 평균 */
function gradMean(img) {
  let s = 0, n = 0;
  for (let y = 0; y < img.height - 1; y++)
    for (let x = 0; x < img.width - 1; x++) {
      const g = gray(img, x, y);
      s += Math.abs(gray(img, x + 1, y) - g) + Math.abs(gray(img, x, y + 1) - g);
      n++;
    }
  return n ? s / n : 0;
}

function mae(a, b) {
  let s = 0;
  for (let i = 0; i < a.data.length; i++) s += Math.abs(a.data[i] - b.data[i]);
  return a.data.length ? s / a.data.length : 0;
}

function region(img, [rx, ry, rw, rh], k) {
  const x = Math.floor(rx * k), y = Math.floor(ry * k);
  return crop(img, x, y, Math.floor((rx + rw) * k) - x, Math.floor((ry + rh) * k) - y);
}

function zoom4(img) {
  const w = img.width * 4, h = img.height * 4;
  const data = new Float32Array(w * h * 3);
  for (let y = 0; y < h; y++)
    for (let x = 0; x < w; x++) {
      const s = ((y >> 2) * img.width + (x >> 2)) * 3, d = (y * w + x) * 3;
      data[d] = img.data[s];
      data[d + 1] = img.data[s + 1];
      data[d + 2] = img.data[s + 2];
    }
  return { width: w, height: h, data };
}

const round = (v, d) => Math.round(v * 10 ** d) / 10 ** d;
const mean = (xs) => xs.reduce((a, b) => a + b, 0) / Math.max(xs.length, 1);

// ---------- 본문 ----------

function main() {
  const src = path.resolve(process.argv[2] || '');
  const zoomOut = process.argv[3] ? path.resolve(process.argv[3]) : null;
  const data = JSON.parse(fs.readFileSync(path.join(src, 'results.json'), 'utf8'));
  const rows = [];
  for (const r of data.results) {
    const { dpr, stage: st } = r;
    const shot = load(path.join(src, r.file));
    const ref = load(path.join(src, r.ref));
    const x0 = Math.round(st.x * dpr), y0 = Math.round(st.y * dpr);
    const h = Math.min(ref.height, shot.height - y0);
    const w = Math.min(ref.width, shot.width - x0);
    const cropShot = crop(shot, x0, y0, w, h);
    const refc = crop(ref, 0, 0, w, h);
    const k = r.scale * dpr; // 스테이지 px → 장치 px
    const row = { key: r.key, mode: r.mode, metrics: {} };
    for (const [name, rect] of Object.entries(REGIONS)) {
      const a = region(cropShot, rect, k), b = region(refc, rect, k);
      row.metrics[name] = { mae: round(mae(a, b), 2), sharp: round(gradMean(a) / Math.max(gradMean(b), 1e-6), 3) };
    }
    const p = (r.report || {}).paragraphs || {};
    const pv = Object.values(p);
    row.breaks_same = pv.length ? pv.every((v) => v.sameBreaks) : null;
    row.height_drift_pct = pv.length ? Math.max(...pv.map((v) => Math.abs(v.heightDriftPct))) : null;
    row.wrap_changed = ((r.report || {}).wrapStress || {}).changed;
    rows.push(row);

    if (zoomOut) {
      fs.mkdirSync(zoomOut, { recursive: true });
      // 카드 B 모서리 + 본문 일부를 4배 확대 (nearest) 로 저장
      const rect = [1500, 380, 320, 200];
      for (const [tag, img] of [['ref', refc], [r.mode, cropShot]]) {
        const out = path.join(zoomOut, `${r.key}.${tag}.zoom.png`);
        if (tag === 'ref' && fs.existsSync(out)) continue;
        savePng(out, zoom4(region(img, rect, k)));
      }
    }
  }

  fs.writeFileSync(path.join(src, 'analysis.json'), JSON.stringify(rows, null, 1));

  // 방식별 평균 요약
  const ORDER = ['transform', 'transform-nosnap', 'zoom', 'units'];
  const modes = [...new Set(rows.map((r) => r.mode))].sort((a, b) => (ORDER.includes(a) ? ORDER.indexOf(a) : 9) - (ORDER.includes(b) ? ORDER.indexOf(b) : 9));
  const names = Object.keys(REGIONS);
  console.log('chrome', data.chrome, '· 합성', data.compositor || '?', '· 케이스', Math.floor(rows.length / Math.max(modes.length, 1)), '개 평균 (mae / sharp)');
  console.log('mode'.padEnd(18) + names.map((n) => n.padStart(16)).join(''));
  for (const m of modes) {
    const sel = rows.filter((r) => r.mode === m);
    let line = m.padEnd(18);
    for (const n of names) {
      const ma = mean(sel.map((r) => r.metrics[n].mae)), sh = mean(sel.map((r) => r.metrics[n].sharp));
      line += `${ma.toFixed(2).padStart(7)} / ${sh.toFixed(2).padStart(5)}`.padStart(16);
    }
    console.log(line);
  }
  console.log();
  console.log('줄바꿈 스트레스 (300문단 중 1:1 레이아웃과 달라진 수, 케이스별)');
  for (const m of modes) console.log('  ' + m.padEnd(18) + rows.filter((r) => r.mode === m).map((r) => String(r.wrap_changed)).join(' '));
  console.log();
  console.log('케이스별 (A_text, B_text, B_edge mae)');
  for (const key of new Set(rows.map((r) => r.key))) {
    const parts = rows
      .filter((r) => r.key === key)
      .map((r) => `${r.mode}: ${r.metrics.A_text.mae.toFixed(1)}/${r.metrics.B_text.mae.toFixed(1)}/${r.metrics.B_edge.mae.toFixed(1)}`);
    console.log(key.padEnd(15), parts.join(' | '));
  }
}

if (require.main === module) main();
module.exports = { load, savePng };

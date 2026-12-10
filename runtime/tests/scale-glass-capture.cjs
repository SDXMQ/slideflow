// SlideFlow §7 검증: scale-glass.html 을 헤드리스 크롬으로 여러 배율·창 크기·스케일 방식으로 찍는다.
// SPDX-License-Identifier: MIT
//
// 사용법: NODE_PATH=<playwright-core 가 설치된 node_modules> node scale-glass-capture.cjs <출력폴더> [chrome 경로]
//   COMPOSITOR=gpu (기본)  : GPU 합성 경로. GPU가 없는 리눅스에선 SwiftShader Vulkan으로 흉내 낸다.
//   COMPOSITOR=software    : 소프트웨어 합성 (GPU 차단 목록·원격 데스크톱·VM에서 WebView2가 떨어지는 경로)
// 결과: <출력폴더>/<케이스>.png, <케이스>.ref.png(참조), results.json
// 분석: python3 scale-glass-analyze.py <출력폴더>
'use strict';
const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright-core');

const OUT = path.resolve(process.argv[2] || 'scale-glass-out');
const CHROME = process.argv[3] || process.env.CHROME || '/usr/bin/google-chrome';
const PAGE = 'file://' + path.join(__dirname, 'scale-glass.html');
const DPRS = [1, 1.25, 1.5];
const VIEWPORTS = [[1280, 720], [1366, 768], [1536, 864], [1100, 619]];
const MODES = [
  { name: 'transform', q: 'mode=transform' },
  { name: 'transform-nosnap', q: 'mode=transform&snap=0' },
  { name: 'zoom', q: 'mode=zoom' },
  { name: 'units', q: 'mode=units' }
];

async function shot(browser, url, viewport, dpr) {
  const ctx = await browser.newContext({ viewport: { width: viewport[0], height: viewport[1] }, deviceScaleFactor: dpr });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(String(e)));
  page.on('console', m => { if (m.type() === 'error') errors.push(m.text()); });
  await page.goto(url);
  await page.evaluate(() => document.fonts.ready);
  await page.waitForTimeout(150);
  const report = await page.evaluate(() => (window.__measure ? window.__measure() : null));
  const stage = await page.evaluate(() => {
    const r = document.querySelector('.sf-stage').getBoundingClientRect();
    return { x: r.left, y: r.top, w: r.width, h: r.height };
  });
  const png = await page.screenshot({ type: 'png' });
  await ctx.close();
  return { report, stage, png, errors };
}

(async () => {
  fs.mkdirSync(OUT, { recursive: true });
  const compositor = process.env.COMPOSITOR || 'gpu';
  const flags = compositor === 'software'
    ? []
    : ['--use-angle=vulkan', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'];
  const browser = await chromium.launch({ executablePath: CHROME, args: ['--no-sandbox', '--hide-scrollbars', ...flags] });
  const version = browser.version();
  const results = [];
  for (const dpr of DPRS) {
    for (const vp of VIEWPORTS) {
      const s = Math.min(vp[0] / 1920, vp[1] / 1080);
      const key = `${vp[0]}x${vp[1]}@${dpr}`;
      // 참조: 1920x1080 CSS, 장치 배율 s×dpr, 스케일 없음
      const ref = await shot(browser, PAGE + '?native=1&ui=0', [1920, 1080], s * dpr);
      fs.writeFileSync(path.join(OUT, key + '.ref.png'), ref.png);
      for (const m of MODES) {
        const r = await shot(browser, PAGE + '?ui=0&' + m.q, vp, dpr);
        const file = `${key}.${m.name}.png`;
        fs.writeFileSync(path.join(OUT, file), r.png);
        results.push({ key, viewport: vp, dpr, scale: s, mode: m.name, file, ref: key + '.ref.png', stage: r.stage, report: r.report, errors: r.errors });
        process.stdout.write('.');
      }
    }
  }
  await browser.close();
  fs.writeFileSync(path.join(OUT, 'results.json'), JSON.stringify({ chrome: version, compositor, results }, null, 1));
  console.log('\n' + results.length + ' captures, chrome ' + version + ', compositor ' + compositor + ' → ' + OUT);
})().catch(e => { console.error(e); process.exit(1); });

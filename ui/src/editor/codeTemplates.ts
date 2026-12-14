import type { CodeContent } from "../model.ts";

/**
 * 코드 블록(Content code)의 라이브러리 목록과 시작 템플릿. 순수 데이터라 테스트에서 바로 읽는다.
 * 라이브러리 id 는 코어 crates/slideflow-core/src/export/code.rs 의 LIBRARIES 와 같아야 한다
 * (버전·무결성 해시는 코어가 갖고, 여기엔 고르는 데 필요한 안내만 둔다. codeTemplates.test.ts 가 맞춰 본다).
 */

export interface CodeLibrary {
  id: string;
  label: string;
  version: string;
  license: string;
  /** 코드에서 쓰는 법 (안내) */
  usage: string;
  /** 무엇에 좋은지 한 줄 */
  about: string;
}

export const CODE_LIBRARIES: CodeLibrary[] = [
  { id: "three", label: "three.js", version: "0.187.0", license: "MIT", usage: 'import * as THREE from "three"', about: "3D 장면·모델·셰이더 (WebGL)" },
  { id: "gsap", label: "GSAP", version: "3.15.1", license: "GSAP Standard License (무료)", usage: "gsap.to(…)", about: "타임라인 애니메이션" },
  { id: "anime", label: "anime.js", version: "5.0.1", license: "MIT", usage: 'import { animate } from "animejs"', about: "가벼운 애니메이션" },
  { id: "p5", label: "p5.js", version: "2.4.0", license: "LGPL-2.1", usage: "new p5((p) => { … })", about: "그림·제너러티브 아트" },
  { id: "matter", label: "Matter.js", version: "0.20.0", license: "MIT", usage: "Matter.Engine …", about: "2D 물리 (떨어지기·부딪히기)" },
  { id: "lottie", label: "Lottie", version: "5.13.0", license: "MIT", usage: "lottie.loadAnimation({ … })", about: "After Effects 애니메이션(JSON) 재생" },
  { id: "d3", label: "D3", version: "7.9.2", license: "ISC", usage: "d3.select(…)", about: "데이터 시각화" },
  { id: "chartjs", label: "Chart.js", version: "4.6.3", license: "MIT", usage: "new Chart(canvas, { … })", about: "움직이는 차트" },
];

export const codeLibrary = (id: string) => CODE_LIBRARIES.find((l) => l.id === id);

/** 편집기에 넣을 때 쓰는 코드 블록 내용 (type 제외) */
export type CodeBody = Omit<CodeContent, "type">;

export interface CodeTemplate {
  id: string;
  label: string;
  hint: string;
  body: CodeBody;
}

const FULL = "html,body{height:100%}\ncanvas{display:block;width:100%;height:100%}";

const THREE_CUBE = `import * as THREE from "three";

const renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
document.body.appendChild(renderer.domElement);

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, 1, 0.1, 100);
camera.position.z = 4;

const cube = new THREE.Mesh(
  new THREE.BoxGeometry(1.4, 1.4, 1.4),
  new THREE.MeshStandardMaterial({ color: 0x6366f1, roughness: 0.35 }),
);
scene.add(cube);
scene.add(new THREE.AmbientLight(0xffffff, 0.6));
const light = new THREE.DirectionalLight(0xffffff, 2);
light.position.set(3, 4, 5);
scene.add(light);

// 마우스를 따라 기울기
let mx = 0, my = 0;
addEventListener("pointermove", (e) => {
  mx = e.clientX / innerWidth - 0.5;
  my = e.clientY / innerHeight - 0.5;
});

function resize() {
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
  renderer.setSize(innerWidth, innerHeight, false);
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
}
addEventListener("resize", resize);
resize();

renderer.setAnimationLoop((t) => {
  cube.rotation.x = t / 1500 + my;
  cube.rotation.y = t / 1000 + mx * 2;
  renderer.render(scene, camera);
});
`;

const P5_ORBIT = `new p5((p) => {
  p.setup = () => {
    p.createCanvas(p.windowWidth, p.windowHeight);
    p.noStroke();
  };
  p.windowResized = () => p.resizeCanvas(p.windowWidth, p.windowHeight);
  p.draw = () => {
    p.background(15, 23, 42, 40);
    const t = p.millis() / 1000;
    for (let i = 0; i < 12; i++) {
      const a = t + (i * Math.PI) / 6;
      p.fill(99 + i * 12, 102, 241, 200);
      p.circle(p.width / 2 + Math.cos(a) * p.width / 4, p.height / 2 + Math.sin(a * 1.3) * p.height / 4, 30);
    }
    p.fill(255);
    p.circle(p.mouseX, p.mouseY, 24);
  };
});
`;

const MATTER_DROP = `const { Engine, Render, Runner, Bodies, Composite, Mouse, MouseConstraint } = Matter;
const W = innerWidth, H = innerHeight;

const engine = Engine.create();
const render = Render.create({
  element: document.body,
  engine,
  options: { width: W, height: H, wireframes: false, background: "transparent", pixelRatio: devicePixelRatio },
});

// 바닥과 양옆 벽
Composite.add(engine.world, [
  Bodies.rectangle(W / 2, H + 25, W, 50, { isStatic: true }),
  Bodies.rectangle(-25, H / 2, 50, H, { isStatic: true }),
  Bodies.rectangle(W + 25, H / 2, 50, H, { isStatic: true }),
]);

const colors = ["#6366f1", "#ec4899", "#f59e0b", "#10b981"];
let n = 0;
const timer = setInterval(() => {
  const x = W * 0.2 + Math.random() * W * 0.6;
  const style = { render: { fillStyle: colors[n % colors.length] }, restitution: 0.5 };
  Composite.add(engine.world, n % 2
    ? Bodies.circle(x, -40, 18 + Math.random() * 18, style)
    : Bodies.rectangle(x, -40, 44, 44, { ...style, chamfer: { radius: 8 } }));
  if (++n >= 40) clearInterval(timer);
}, 250);

// 끌어서 던지기
const mouse = Mouse.create(render.canvas);
Composite.add(engine.world, MouseConstraint.create(engine, { mouse, constraint: { stiffness: 0.2, render: { visible: false } } }));
render.mouse = mouse;

Render.run(render);
Runner.run(Runner.create(), engine);
`;

const PARTICLES = `const c = document.querySelector("canvas");
const ctx = c.getContext("2d");
const dpr = Math.min(devicePixelRatio, 2);
let W = 0, H = 0;
function resize() {
  W = innerWidth; H = innerHeight;
  c.width = W * dpr; c.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener("resize", resize);
resize();

const pts = Array.from({ length: 90 }, () => ({ x: Math.random() * W, y: Math.random() * H, vx: 0, vy: 0 }));
const m = { x: -1e9, y: -1e9 };
addEventListener("pointermove", (e) => { m.x = e.clientX; m.y = e.clientY; });
document.addEventListener("pointerleave", () => { m.x = m.y = -1e9; });

(function frame() {
  ctx.clearRect(0, 0, W, H);
  for (const p of pts) {
    const dx = p.x - m.x, dy = p.y - m.y, d = Math.hypot(dx, dy);
    if (d < 120 && d > 0) { p.vx += (dx / d) * 0.4; p.vy += (dy / d) * 0.4; } // 마우스를 피한다
    p.vx = p.vx * 0.96 + (Math.random() - 0.5) * 0.08;
    p.vy = p.vy * 0.96 + (Math.random() - 0.5) * 0.08;
    p.x += p.vx; p.y += p.vy;
    if (p.x < 0 || p.x > W) p.vx *= -1;
    if (p.y < 0 || p.y > H) p.vy *= -1;
  }
  ctx.strokeStyle = "rgba(99,102,241,.35)";
  for (let i = 0; i < pts.length; i++) {
    for (let j = i + 1; j < pts.length; j++) {
      const a = pts[i], b = pts[j];
      if (Math.hypot(a.x - b.x, a.y - b.y) < 90) {
        ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();
      }
    }
  }
  ctx.fillStyle = "#6366f1";
  for (const p of pts) { ctx.beginPath(); ctx.arc(p.x, p.y, 2.5, 0, Math.PI * 2); ctx.fill(); }
  requestAnimationFrame(frame);
})();
`;

const GSAP_TITLE = `const el = document.querySelector(".title");
el.innerHTML = [...el.textContent].map((ch) => \`<span>\${ch === " " ? "&nbsp;" : ch}</span>\`).join("");

gsap.from(".title span", { y: 80, opacity: 0, rotate: 12, duration: 0.8, ease: "back.out(2)", stagger: 0.05 });
gsap.to(".title span", { y: -10, duration: 1.2, ease: "sine.inOut", stagger: { each: 0.08, repeat: -1, yoyo: true }, delay: 1.2 });
`;

export const CODE_TEMPLATES: CodeTemplate[] = [
  {
    id: "blank",
    label: "빈 코드 블록",
    hint: "HTML·CSS·JS 를 직접 씁니다",
    body: {
      name: "",
      html: '<div class="hello">Hello, SlideFlow</div>',
      css: "html,body{height:100%}\nbody{display:grid;place-items:center;font:600 48px system-ui,sans-serif;color:#4f46e5}",
      js: "",
      interactive: true,
    },
  },
  {
    id: "three-cube",
    label: "three.js 회전 큐브",
    hint: "마우스를 따라 기우는 3D 큐브",
    body: { name: "3D 큐브", html: "", css: FULL, js: THREE_CUBE, libraries: ["three"], interactive: true },
  },
  {
    id: "particles",
    label: "마우스 반응 입자",
    hint: "라이브러리 없이 캔버스로, 마우스를 피하는 점과 선",
    body: { name: "입자", html: "<canvas></canvas>", css: FULL, js: PARTICLES, interactive: true },
  },
  {
    id: "matter-drop",
    label: "Matter.js 물리 낙하",
    hint: "도형이 떨어져 쌓이고 끌어서 던질 수 있다",
    body: { name: "물리 낙하", html: "", css: FULL, js: MATTER_DROP, libraries: ["matter"], interactive: true },
  },
  {
    id: "p5-orbit",
    label: "p5.js 스케치",
    hint: "도는 원과 마우스 커서",
    body: { name: "p5 스케치", html: "", css: FULL, js: P5_ORBIT, libraries: ["p5"], interactive: true },
  },
  {
    id: "gsap-title",
    label: "GSAP 글자 등장",
    hint: "글자가 하나씩 튀어 오르고 물결친다",
    body: {
      name: "글자 등장",
      html: '<h1 class="title">움직이는 제목</h1>',
      css: "html,body{height:100%;margin:0}\nbody{display:grid;place-items:center}\n.title{font:800 96px system-ui,sans-serif;color:#4f46e5;margin:0}\n.title span{display:inline-block}",
      js: GSAP_TITLE,
      libraries: ["gsap"],
      interactive: false,
    },
  },
];

/** HTML·CSS·JS 합친 크기 한도 (코어 MAX_CODE_BYTES 와 같다) */
export const MAX_CODE_BYTES = 1024 * 1024;

export function codeBytes(c: Pick<CodeBody, "html" | "css" | "js">): number {
  const enc = new TextEncoder();
  return enc.encode(c.html).length + enc.encode(c.css).length + enc.encode(c.js).length;
}

/** 앱(Tauri)에서 코드 블록 iframe 문서 URL. Windows 웹뷰는 http://<scheme>.localhost 형식을 쓴다 */
export function codeDocUrl(elementId: string, windows: boolean, bust?: number): string {
  const base = windows ? "http://sf-code.localhost/" : "sf-code://localhost/";
  return base + encodeURIComponent(elementId) + (bust ? `?v=${bust}` : "");
}

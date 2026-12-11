// GitHub Pages 사이트를 dist/ 에 모은다.
//   /           소개 페이지 (web/site)
//   /app/       웹 편집기 (vite build 결과)
//   /demo/      SlideFlow 가 내보낸 데모 덱 (docs/demo) — README 의 "데모 보기" 주소
//   /media/     스크린샷 (docs/media)
import { cpSync, existsSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const at = (p) => fileURLToPath(new URL(p, import.meta.url));
const dist = at("../dist/");
if (!existsSync(`${dist}app/index.html`)) throw new Error("dist/app 이 없습니다. vite build 를 먼저 실행하세요.");

cpSync(at("../site/"), dist, { recursive: true });
cpSync(at("../../docs/demo/"), `${dist}demo/`, { recursive: true });
cpSync(at("../../docs/media/"), `${dist}media/`, { recursive: true });
cpSync(at("../../src-tauri/icons/app-icon.svg"), `${dist}icon.svg`);
// GitHub Pages 의 Jekyll 처리를 끈다 (_ 로 시작하는 파일도 그대로)
writeFileSync(`${dist}.nojekyll`, "");
console.log(`사이트: ${dist}`);

import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const testFile = resolve(root, "runtime/tests/runtime.test.html");

function findBrowser() {
  if (process.env.CHROME_BIN && existsSync(process.env.CHROME_BIN)) {
    return process.env.CHROME_BIN;
  }
  const candidates =
    process.platform === "win32"
      ? [
          "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe",
          "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
          "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
        ]
      : process.platform === "darwin"
        ? [
            "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
            "/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge",
          ]
        : ["google-chrome", "chromium", "chromium-browser", "microsoft-edge"];

  for (const c of candidates) {
    if (c.includes("/") || c.includes("\\")) {
      if (existsSync(c)) return c;
    } else {
      try {
        const out = execFileSync("which", [c], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim();
        if (out) return out.split(/\r?\n/)[0];
      } catch {
        // try next candidate
      }
    }
  }
  throw new Error("Chrome 또는 Edge 브라우저를 찾을 수 없습니다. CHROME_BIN 환경변수를 지정하세요.");
}

const browser = findBrowser();
const url = pathToFileURL(testFile).href;
let dom = "";
try {
  dom = execFileSync(
    browser,
    [
      "--headless=new",
      "--no-sandbox",
      "--disable-gpu",
      // CI 의 Windows Server 는 애니메이션 효과가 꺼져 있어 동작 줄이기로 잡힌다. 재생 순서를 검사하려면 끈 상태여야 한다.
      "--force-prefers-no-reduced-motion",
      "--dump-dom",
      "--virtual-time-budget=5000",
      url,
    ],
    { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] },
  );
} catch (err) {
  // Windows 일부 환경에서는 브라우저가 DOM 을 정상 출력한 뒤에도 보조 프로세스 종료 코드 1을 반환할 수 있다.
  dom = String(err?.stdout ?? "");
  if (!dom.includes("<title>")) {
    throw err;
  }
}

const titleMatch = /<title>(.*?)<\/title>/i.exec(dom);
const title = titleMatch ? titleMatch[1].trim() : "";
const outMatch = /<pre id="out">([\s\S]*?)<\/pre>/i.exec(dom);
const report = outMatch ? outMatch[1].trim() : "";

if (!/^PASS \d+$/.test(title) || /(?:^|\n)FAIL /m.test(report)) {
  console.error(`런타임 테스트 실패 (title=${JSON.stringify(title)})`);
  if (report) console.error(report);
  process.exit(1);
}

console.log(`SlideFlow runtime tests: ${title}`);

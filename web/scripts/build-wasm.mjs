// slideflow-wasm 크레이트를 wasm32 로 빌드하고 wasm-bindgen 으로 JS 바인딩을 src/wasm-pkg/ 에 만든다.
// 필요: rustup target add wasm32-unknown-unknown, cargo install wasm-bindgen-cli (Cargo.lock 의 wasm-bindgen 과 같은 버전)
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("../..", import.meta.url));
const out = fileURLToPath(new URL("../src/wasm-pkg", import.meta.url));
const run = (cmd, args) => execFileSync(cmd, args, { cwd: root, stdio: "inherit" });

// Cargo.lock 과 CLI 버전이 다르면 wasm-bindgen 이 실패하므로 먼저 알려 준다
const lock = readFileSync(`${root}/Cargo.lock`, "utf8");
const want = lock.match(/name = "wasm-bindgen"\nversion = "([^"]+)"/)?.[1];
let have = "";
try {
  have = execFileSync("wasm-bindgen", ["--version"], { encoding: "utf8" }).trim().split(" ").pop();
} catch {
  console.error(`wasm-bindgen CLI 가 없습니다. 설치: cargo install wasm-bindgen-cli --version ${want} --locked`);
  process.exit(1);
}
if (want && have !== want) {
  console.error(`wasm-bindgen CLI ${have} ≠ Cargo.lock ${want}. 설치: cargo install wasm-bindgen-cli --version ${want} --locked`);
  process.exit(1);
}

run("cargo", ["build", "-p", "slideflow-wasm", "--target", "wasm32-unknown-unknown", "--profile", "wasm-release"]);
const wasm = `${root}/target/wasm32-unknown-unknown/wasm-release/slideflow_wasm.wasm`;
if (!existsSync(wasm)) throw new Error(`빌드 결과가 없음: ${wasm}`);
run("wasm-bindgen", ["--target", "web", "--out-dir", out, "--out-name", "slideflow", wasm]);
console.log(`wasm 바인딩: ${out}`);

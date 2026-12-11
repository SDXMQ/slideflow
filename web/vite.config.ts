import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath } from "node:url";

/**
 * 웹 데모 빌드: ui/ 편집기를 그대로 빌드하되, Tauri 모듈을 브라우저 shim 으로 바꿔 끼운다.
 * shim 은 slideflow-core 를 WebAssembly 로 직접 부른다 (web/wasm). ui 코드는 고치지 않는다.
 */
const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));

export default defineConfig({
  root: here("../ui"),
  // GitHub Pages 의 /slideflow/app/ 아래 어디서든 열리도록 상대 경로
  base: "./",
  publicDir: false,
  plugins: [react()],
  resolve: {
    alias: [
      { find: /^@tauri-apps\/api\/core$/, replacement: here("./src/shim/core.ts") },
      { find: /^@tauri-apps\/api\/event$/, replacement: here("./src/shim/event.ts") },
      { find: /^@tauri-apps\/plugin-dialog$/, replacement: here("./src/shim/dialog.ts") },
    ],
  },
  define: {
    "import.meta.env.VITE_SLIDEFLOW_WEB": JSON.stringify("1"),
  },
  server: {
    port: 5180,
    // ../runtime (슬라이드 쇼 런타임), ../samples, web/src 를 읽는다
    fs: { allow: [here("..")] },
  },
  build: {
    outDir: here("./dist/app"),
    emptyOutDir: true,
    target: "es2022",
    chunkSizeWarningLimit: 4096,
  },
});

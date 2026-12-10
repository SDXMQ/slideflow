import { defineConfig, searchForWorkspaceRoot } from "vite";
import react from "@vitejs/plugin-react";

// Tauri가 기대하는 고정 포트. src-tauri/tauri.conf.json의 devUrl과 맞춘다.
const host = process.env.TAURI_DEV_HOST;

export default defineConfig({
  plugins: [react()],
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host ? { protocol: "ws", host, port: 1421 } : undefined,
    watch: { ignored: ["**/src-tauri/**"] },
    // 슬라이드 쇼가 ../runtime/slideflow-runtime.js 를 번들로 import 한다 (CSP 상 인라인 스크립트 불가)
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), "../runtime"] },
  },
  envPrefix: ["VITE_", "TAURI_ENV_*"],
  build: {
    // WebView2(Chromium) 전용
    target: "chrome120",
    minify: !process.env.TAURI_ENV_DEBUG,
    sourcemap: !!process.env.TAURI_ENV_DEBUG,
  },
});

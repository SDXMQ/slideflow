# SlideFlow 웹 데모

데스크톱 편집기(`ui/`)를 **코드 수정 없이** 브라우저에서 돌리는 데모와, GitHub Pages 소개 사이트입니다.

- 주소: <https://sdxmq.github.io/slideflow/> (소개) · `/app/` (편집기) · `/demo/` (내보낸 데모 덱)
- 배포: `.github/workflows/pages.yml` 이 main 에 들어갈 때마다 빌드해 올립니다. PR 에서는 빌드만 확인합니다.

## 어떻게 동작하나

```
ui/ (React 편집기)  ──invoke()──▶  @tauri-apps/api/core
                                     │  데스크톱: Tauri IPC → src-tauri → slideflow-core
                                     └─ 웹: Vite alias → web/src/shim/core.ts → web/src/backend.ts
                                                         → slideflow-core (WebAssembly, web/wasm)
```

- `web/wasm/`: `slideflow-core` 를 `wasm32-unknown-unknown` 으로 빌드한 바인딩. 데스크톱 Tauri 명령과 같은 일을 합니다.
  libwebp(C) 는 wasm 으로 빌드하기 어려워 core 의 `webp` 기능을 끄고, 내보낼 때 불투명 그림은 JPEG, 투명 그림은 무손실 WebP 로 압축합니다.
- `web/src/shim/`: `@tauri-apps/api/core`, `@tauri-apps/api/event`, `@tauri-apps/plugin-dialog` 를 대신하는 모듈. `web/vite.config.ts` 의 alias 로 바꿔 끼웁니다.
- 파일 열기는 브라우저 파일 선택, 저장(.sflow)과 HTML 내보내기는 내려받기, 자동 저장 복구본은 IndexedDB 에 둡니다.
- PC 글꼴 목록은 비어 있습니다 (웹 글꼴과 글꼴 파일 가져오기는 됩니다).
- `?sample=showcase` 처럼 주소에 `samples/*.json` 이름을 붙이면 그 샘플로 시작합니다.

## 직접 빌드하기

필요한 도구: Rust(+ `wasm32-unknown-unknown` 타깃), Cargo.lock 과 같은 버전의 `wasm-bindgen-cli`, Node.js LTS.

```sh
rustup target add wasm32-unknown-unknown
cargo install wasm-bindgen-cli --version 0.2.130 --locked   # Cargo.lock 의 wasm-bindgen 버전
(cd ui && npm ci)
cd web && npm ci
npm run wasm     # web/src/wasm-pkg 생성
npm run dev      # http://localhost:5180 에서 편집기
npm run build    # wasm + 연기 시험 + 편집기 + 소개 페이지 → web/dist
npm run preview  # 빌드 결과 확인
```

## ui 를 고칠 때

웹 데모는 `ui/` 를 그대로 빌드하므로 따로 맞출 것은 없습니다. 새 Tauri 명령(`invoke("…")`)을 추가했다면
`web/src/backend.ts` 의 `handlers` 와 `web/wasm/src/lib.rs` 에 같은 기능을 넣어 주세요. 없으면 웹에서는
"웹 데모에서는 지원하지 않는 기능" 오류가 납니다.

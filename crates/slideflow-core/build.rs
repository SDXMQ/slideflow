//! runtime/slideflow-runtime.{js,css} 와 slideflow-tools.{js,css} 를 OUT_DIR 로 복사해 include_str! 로 내장한다.
//! 런타임 파일이 아직 없으면 최소 스텁을 사용한다 (core 단독 빌드 가능).
use std::{env, fs, path::PathBuf};

const JS_STUB: &str = "/* slideflow-runtime stub: runtime/slideflow-runtime.js 없음 */\n";
const CSS_STUB: &str = "/* slideflow-runtime stub */\n.sf-deck{position:relative;overflow:hidden}\n.sf-slide{position:absolute;inset:0}\n.sf-slide+.sf-slide{display:none}\n.sf-el{position:absolute;box-sizing:border-box}\n";

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let runtime_dir = manifest.join("../../runtime");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    for (name, stub) in [
        ("slideflow-runtime.js", JS_STUB),
        ("slideflow-runtime.css", CSS_STUB),
        // 발표 중 도구 (없으면 빈 파일: 내보내기에서 도구만 빠진다)
        ("slideflow-tools.js", ""),
        ("slideflow-tools.css", ""),
    ] {
        let src = runtime_dir.join(name);
        println!("cargo:rerun-if-changed={}", src.display());
        let content = fs::read_to_string(&src).unwrap_or_else(|_| stub.to_string());
        fs::write(out.join(name), content).unwrap();
    }
    println!("cargo:rerun-if-changed={}", runtime_dir.display());

    // 선택형 효과 모듈 (runtime/effects). 없으면 빈 파일 — 내보내기는 그 모듈만 빠진다.
    let fx_out = out.join("effects");
    fs::create_dir_all(&fx_out).unwrap();
    for name in [
        "fx-base.js",
        "ambient.js",
        "ambient.css",
        "scene3d.js",
        "motion.js",
        "motion.css",
        "text.js",
        "text.css",
        "transitions3d.js",
        "transitions3d.css",
        "model3d.js",
        "model3d.css",
        "interact.js",
        "interact.css",
    ] {
        let src = runtime_dir.join("effects").join(name);
        println!("cargo:rerun-if-changed={}", src.display());
        fs::write(fx_out.join(name), fs::read_to_string(&src).unwrap_or_default()).unwrap();
    }
}

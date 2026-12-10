//! runtime/slideflow-runtime.{js,css} 를 OUT_DIR 로 복사해 include_str! 로 내장한다.
//! 런타임 파일이 아직 없으면 최소 스텁을 사용한다 (core 단독 빌드 가능).
use std::{env, fs, path::PathBuf};

const JS_STUB: &str = "/* slideflow-runtime stub: runtime/slideflow-runtime.js 없음 */\n";
const CSS_STUB: &str = "/* slideflow-runtime stub */\n.sf-deck{position:relative;overflow:hidden}\n.sf-slide{position:absolute;inset:0}\n.sf-slide+.sf-slide{display:none}\n.sf-el{position:absolute;box-sizing:border-box}\n";

fn main() {
    let manifest = PathBuf::from(env::var("CARGO_MANIFEST_DIR").unwrap());
    let runtime_dir = manifest.join("../../runtime");
    let out = PathBuf::from(env::var("OUT_DIR").unwrap());
    for (name, stub) in [("slideflow-runtime.js", JS_STUB), ("slideflow-runtime.css", CSS_STUB)] {
        let src = runtime_dir.join(name);
        println!("cargo:rerun-if-changed={}", src.display());
        let content = fs::read_to_string(&src).unwrap_or_else(|_| stub.to_string());
        fs::write(out.join(name), content).unwrap();
    }
    println!("cargo:rerun-if-changed={}", runtime_dir.display());
}

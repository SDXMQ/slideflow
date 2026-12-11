//! 발표 중 도구 (runtime/slideflow-tools.*) 를 내보내기에 싣는 규칙.

use slideflow_core::export::html::{self, ExportOptions, NoAssets, TOOLS_JS};
use slideflow_core::export::site::render_site;
use slideflow_core::model::*;
use slideflow_core::{MemoryAssets, sample};

#[test]
fn single_html_loads_tools_before_runtime() {
    let doc = sample::demo();
    assert!(doc.show.tools, "기본값은 도구 켬");
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let tools = out.find("global.SlideFlowTools = {").expect("도구 스크립트");
    let runtime = out.find("global.SlideFlow = api").expect("런타임");
    assert!(tools < runtime, "도구가 런타임보다 먼저 실려야 덱에 붙는다");
    assert!(out.contains(".sf-tools-layer"));
    assert!(!html::render_deck_markup(&doc, &NoAssets).contains("data-tools="));
    assert!(!TOOLS_JS.contains("</script"));
}

#[test]
fn tools_off_and_colors() {
    let mut doc = sample::demo();
    doc.show.tools = false;
    doc.show.pen_color = Some("#2563eb".into());
    doc.show.laser_color = Some("red;}body{display:none".into());
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.contains(r#"data-tools="false""#));
    assert!(!out.contains("global.SlideFlowTools = {"));
    assert!(!out.contains(".sf-tools-layer"));
    assert!(out.contains(r##"data-pen-color="#2563eb""##));
    assert!(!out.contains("data-laser-color"), "안전하지 않은 색은 뺀다");
    // 런타임 없이 내보내면 도구도 없다
    let bare = html::render_deck(
        &sample::demo(),
        &NoAssets,
        &ExportOptions {
            include_runtime: false,
            ..ExportOptions::default()
        },
    );
    assert!(!bare.contains("global.SlideFlowTools = {") && !bare.contains(".sf-tools-layer"));
}

#[test]
fn site_has_tools_file() {
    let doc = sample::demo();
    let files = render_site(&doc, &MemoryAssets::default(), &ExportOptions::default());
    let get = |p: &str| {
        files
            .iter()
            .find(|f| f.path == p)
            .map(|f| String::from_utf8(f.bytes.clone()).unwrap())
    };
    let html = get("index.html").unwrap();
    let t = html.find("js/tools.js").expect("도구 스크립트 태그");
    assert!(t < html.find("js/slideflow.js").unwrap());
    assert!(get("js/tools.js").unwrap().contains("global.SlideFlowTools = {"));
    assert!(get("css/slideflow.css").unwrap().contains(".sf-tools-layer"));

    let mut off = sample::demo();
    off.show.tools = false;
    let files = render_site(&off, &MemoryAssets::default(), &ExportOptions::default());
    assert!(files.iter().all(|f| f.path != "js/tools.js"));
}

#[test]
fn show_settings_json_defaults() {
    // 옛 문서: tools 키가 없으면 켬, 기본값은 저장하지 않는다
    let s: ShowSettings = serde_json::from_str(r#"{"loopUntilEsc":true}"#).unwrap();
    assert!(s.tools && s.pen_color.is_none());
    let json = serde_json::to_string(&ShowSettings::default()).unwrap();
    assert!(!json.contains("tools") && !json.contains("penColor"), "{json}");
    let off = ShowSettings {
        tools: false,
        laser_color: Some("#00ff00".into()),
        ..Default::default()
    };
    let json = serde_json::to_string(&off).unwrap();
    assert!(
        json.contains(r#""tools":false"#) && json.contains(r##""laserColor":"#00ff00""##),
        "{json}"
    );
    assert_eq!(serde_json::from_str::<ShowSettings>(&json).unwrap(), off);
}

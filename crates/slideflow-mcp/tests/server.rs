//! JSON-RPC 로 서버를 처음부터 끝까지 몰아 보는 테스트.

use serde_json::{Value, json};
use slideflow_mcp::Server;

struct Client {
    server: Server,
    next: u64,
}

impl Client {
    fn new() -> Self {
        let mut c = Client {
            server: Server::default(),
            next: 1,
        };
        let init = c.request(
            "initialize",
            json!({ "protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": { "name": "test", "version": "0" } }),
        );
        assert_eq!(init["result"]["serverInfo"]["name"], "slideflow");
        assert!(
            c.server
                .handle_line(r#"{"jsonrpc":"2.0","method":"notifications/initialized"}"#)
                .is_none()
        );
        c
    }

    fn request(&mut self, method: &str, params: Value) -> Value {
        let id = self.next;
        self.next += 1;
        let line = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params }).to_string();
        let out = self.server.handle_line(&line).expect("응답이 있어야 함");
        let v: Value = serde_json::from_str(&out).unwrap();
        assert_eq!(v["id"], id);
        v
    }

    /// 도구를 부르고 (텍스트, 오류 여부) 를 돌려준다
    fn call(&mut self, name: &str, args: Value) -> (String, bool) {
        let v = self.request("tools/call", json!({ "name": name, "arguments": args }));
        let r = &v["result"];
        (
            r["content"][0]["text"].as_str().unwrap_or_default().to_string(),
            r["isError"] == true,
        )
    }

    fn ok(&mut self, name: &str, args: Value) -> String {
        let (text, err) = self.call(name, args);
        assert!(!err, "{name} 실패: {text}");
        text
    }

    fn summary(&mut self) -> Value {
        serde_json::from_str(&self.ok("deck_summary", json!({}))).unwrap()
    }
}

fn temp_dir(name: &str) -> std::path::PathBuf {
    let d = std::env::temp_dir().join(format!("slideflow-mcp-{name}-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&d);
    std::fs::create_dir_all(&d).unwrap();
    d
}

#[test]
fn initialize_negotiates_version() {
    let mut s = Server::default();
    let out = s
        .handle_line(r#"{"jsonrpc":"2.0","id":1,"method":"initialize","params":{"protocolVersion":"1999-01-01"}}"#)
        .unwrap();
    let v: Value = serde_json::from_str(&out).unwrap();
    assert_eq!(v["result"]["protocolVersion"], "2025-06-18");
    assert!(v["result"]["capabilities"]["tools"].is_object());
}

#[test]
fn errors_are_reported() {
    let mut c = Client::new();
    let bad = c.server.handle_line("{not json").unwrap();
    assert!(bad.contains("-32700"));
    let v = c.request("nope", json!({}));
    assert_eq!(v["error"]["code"], -32601);
    let v = c.request("tools/call", json!({ "name": "nope", "arguments": {} }));
    assert_eq!(v["error"]["code"], -32602);
    // 문서를 열기 전에는 도구 오류 (프로토콜 오류 아님)
    let (text, err) = c.call("deck_summary", json!({}));
    assert!(err && text.contains("open_deck"), "{text}");
}

#[test]
fn tools_list_has_schemas() {
    let mut c = Client::new();
    let v = c.request("tools/list", json!({}));
    let tools = v["result"]["tools"].as_array().unwrap();
    assert!(tools.len() >= 20);
    for t in tools {
        assert_eq!(t["inputSchema"]["type"], "object", "{}", t["name"]);
        assert!(t["description"].as_str().is_some_and(|d| !d.is_empty()));
    }
}

#[test]
fn build_save_reopen_export() {
    let dir = temp_dir("roundtrip");
    let deck = dir.join("talk.sflow");
    let mut c = Client::new();

    c.ok("open_deck", json!({ "create": true, "path": deck, "title": "MCP 테스트" }));
    let s = c.summary();
    assert_eq!(s["title"], "MCP 테스트");
    assert_eq!(s["unsavedChanges"], true);
    let first = s["slides"][0]["id"].as_str().unwrap().to_string();

    let out = c.ok("add_slide", json!({ "title": "둘째 장", "body": "하나\n둘\n셋" }));
    assert!(out.contains("2번째"), "{out}");
    c.ok(
        "add_text",
        json!({ "slide": 1, "text": "안녕하세요", "x": 100, "y": 100, "w": 800, "h": 200, "size": 72, "bold": true, "align": "center" }),
    );
    let shape = c.ok(
        "add_shape",
        json!({ "slide": first, "shape": "roundRect", "fill": { "angle": 90, "colors": ["#111", "#4338ca"] }, "radius": 24 }),
    );
    let shape_id = shape.split_whitespace().nth(1).unwrap().to_string();
    c.ok("set_animation", json!({ "element": shape_id, "preset": "zoom-in" }));
    c.ok(
        "set_animation",
        json!({ "element": shape_id, "preset": "move-to", "trigger": "after-previous", "to": { "x": 200 } }),
    );
    c.ok("set_transition", json!({ "slide": "all", "kind": "fade", "durationMs": 400 }));
    c.ok("set_background", json!({ "slide": 2, "fill": "#0f172a" }));
    c.ok("set_notes", json!({ "slide": 2, "notes": "여기서 질문 받기" }));

    let s = c.summary();
    let slides = s["slides"].as_array().unwrap();
    assert_eq!(slides.len(), 2);
    assert_eq!(slides[1]["elements"].as_array().unwrap().len(), 2);
    assert_eq!(slides[1]["elements"][1]["text"], "하나\n둘\n셋");
    assert_eq!(slides[1]["notes"], "여기서 질문 받기");
    let els = slides[0]["elements"].as_array().unwrap();
    let anims = els.iter().find(|e| e["id"] == shape_id.as_str()).unwrap()["animations"]
        .as_array()
        .unwrap();
    assert_eq!(anims.len(), 2);
    assert_eq!(anims[1]["order"], 1);

    // 고치기 + 되돌리기
    let text_id = els.iter().find(|e| e["kind"] == "text").unwrap()["id"]
        .as_str()
        .unwrap()
        .to_string();
    c.ok(
        "update_element",
        json!({ "element": text_id, "text": "반갑습니다", "color": "#ef4444", "x": 50 }),
    );
    let el: Value = serde_json::from_str(&c.ok("get_element", json!({ "element": text_id }))).unwrap();
    assert_eq!(el["frame"]["x"], 50.0);
    let run = &el["content"]["paragraphs"][0]["runs"][0];
    assert_eq!(run["text"], "반갑습니다");
    assert_eq!(run["bold"], true, "기존 서식을 이어받아야 함");
    assert_eq!(run["color"], "#ef4444");
    c.ok("undo", json!({}));
    let el: Value = serde_json::from_str(&c.ok("get_element", json!({ "element": text_id }))).unwrap();
    assert_eq!(el["content"]["paragraphs"][0]["runs"][0]["text"], "안녕하세요");
    c.ok("redo", json!({}));

    // 코어 커맨드 직접
    c.ok(
        "apply_commands",
        json!({ "commands": [{ "type": "setSlideHidden", "slideId": first, "hidden": true }] }),
    );
    assert_eq!(c.summary()["slides"][0]["hidden"], true);
    let (msg, err) = c.call("apply_commands", json!({ "commands": [{ "type": "noSuchCommand" }] }));
    assert!(err, "{msg}");

    // 저장 → 다시 열기
    c.ok("save_deck", json!({}));
    assert!(deck.exists());
    assert_eq!(c.summary()["unsavedChanges"], false);
    c.ok("open_deck", json!({ "path": deck }));
    let s = c.summary();
    assert_eq!(s["slides"].as_array().unwrap().len(), 2);
    assert_eq!(s["slides"][1]["transition"], "fade");

    // HTML 내보내기
    let html = dir.join("talk.html");
    c.ok("export_html", json!({ "path": html }));
    let page = std::fs::read_to_string(&html).unwrap();
    assert!(page.contains("sf-deck") && page.contains("반갑습니다"));
    assert!(page.contains("여기서 질문 받기"), "발표자 노트는 발표자 보기용으로 남아야 함");

    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn guards_unsaved_changes_and_bad_input() {
    let dir = temp_dir("guards");
    let mut c = Client::new();
    c.ok("open_deck", json!({ "create": true }));
    c.ok("add_slide", json!({}));
    let (msg, err) = c.call("open_deck", json!({ "create": true }));
    assert!(err && msg.contains("저장하지 않은"), "{msg}");
    c.ok("open_deck", json!({ "create": true, "discard": true }));

    for (tool, args) in [
        ("add_text", json!({ "slide": 9, "text": "x" })),
        ("add_shape", json!({ "slide": 1, "shape": "blob" })),
        ("set_animation", json!({ "element": "nope", "preset": "fade-in" })),
        ("move_slide", json!({ "slide": 1, "to": 5 })),
        ("update_element", json!({ "element": "nope", "x": 1 })),
        ("save_deck", json!({})),
        ("add_image", json!({ "slide": 1, "path": dir.join("missing.png") })),
    ] {
        let (msg, err) = c.call(tool, args);
        assert!(err, "{tool} 는 실패해야 함: {msg}");
    }
    let _ = std::fs::remove_dir_all(&dir);
}

#[test]
fn add_image_keeps_aspect_and_embeds() {
    let dir = temp_dir("image");
    // 4x2 PNG
    let png = dir.join("pic.png");
    let img = image::RgbaImage::from_pixel(4, 2, image::Rgba([255, 0, 0, 255]));
    img.save(&png).unwrap();

    let mut c = Client::new();
    c.ok("open_deck", json!({ "create": true }));
    c.ok("add_image", json!({ "slide": 1, "path": png, "w": 400, "alt": "빨간 상자" }));
    let el = c.summary()["slides"][0]["elements"]
        .as_array()
        .unwrap()
        .iter()
        .find(|e| e["kind"] == "image")
        .cloned()
        .unwrap();
    assert_eq!(el["frame"]["w"], 400.0);
    assert_eq!(el["frame"]["h"], 200.0);
    assert_eq!(el["alt"], "빨간 상자");

    let out = dir.join("pic.sflow");
    c.ok("save_deck", json!({ "path": out }));
    c.ok("open_deck", json!({ "path": out }));
    let html = dir.join("pic.html");
    c.ok("export_html", json!({ "path": html }));
    assert!(std::fs::read_to_string(&html).unwrap().contains("data:image/png"));
    let _ = std::fs::remove_dir_all(&dir);
}

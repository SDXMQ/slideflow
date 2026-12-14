//! MCP 도구 정의와 실행.
//!
//! 요소는 JSON 으로 만든 뒤 코어 모델로 역직렬화한다. 모델에 새 필드가 생겨도
//! (`#[serde(default)]`) 여기 코드를 고칠 필요가 없게 하려는 것이다.

use std::path::{Path, PathBuf};

use serde_json::{Map, Value, json};
use slideflow_core::Command;
use slideflow_core::assets::register_asset;
use slideflow_core::model::{
    AnimPreset, Animation, AssetKind, Background, Content, Element, MoveTarget, Paragraph, Presentation, Slide, TextContent, Transition,
};
use slideflow_core::sample;

use crate::session::{Session, ToolResult};

pub const INSTRUCTIONS: &str = "SlideFlow 프레젠테이션(.sflow)을 편집하는 도구입니다. \
먼저 open_deck 으로 파일을 열거나 새로 만들고, deck_summary 로 구성을 본 뒤 고치세요. \
좌표는 슬라이드 픽셀(기본 1920x1080, 왼쪽 위가 0,0)입니다. 슬라이드는 1부터 세는 번호나 id(s1 등)로, \
요소는 id(e3 등)로 가리킵니다. 고친 내용은 save_deck 으로 저장해야 파일에 남고, export_html 은 \
브라우저에서 바로 발표할 수 있는 단일 HTML 을 만듭니다. 실수는 undo 로 되돌릴 수 있습니다.";

const ANIM_PRESETS: &[&str] = &[
    "fade-in",
    "slide-in-left",
    "slide-in-right",
    "slide-in-up",
    "slide-in-down",
    "zoom-in",
    "blur-in",
    "typewriter",
    "fade-out",
    "slide-out-left",
    "slide-out-right",
    "slide-out-up",
    "slide-out-down",
    "zoom-out",
    "blur-out",
    "pulse",
    "shake",
    "glow",
    "spin",
    "grow",
    "fill-color",
    "font-color",
    "transparency",
    "underline",
    "wave",
    "line-color",
    "object-color",
    "complementary-color",
    "brush-color",
    "bold-reveal",
    "move-to",
    "appear",
    "wipe-in-left",
    "wipe-in-right",
    "wipe-in-up",
    "wipe-in-down",
    "split-in",
    "wheel-in",
    "grow-turn-in",
    "swivel-in",
    "bounce-in",
    "float-in",
    "rise-up",
    "disappear",
    "wipe-out-left",
    "wipe-out-right",
    "wipe-out-up",
    "wipe-out-down",
    "split-out",
    "wheel-out",
    "shrink-turn-out",
    "swivel-out",
    "bounce-out",
    "float-out",
    "sink-down",
    "teeter",
    "color-pulse",
    "bold-flash",
    "darken",
    "lighten",
    "desaturate",
    "grow-shrink",
];

const TRANSITIONS: &[&str] = &[
    "none",
    "fade",
    "slide",
    "zoom",
    "wipe",
    "cover",
    "reveal",
    "flip",
    "blur",
    "morph",
    "cube",
    "flip3d",
    "tilt",
    "split",
    "flash",
    "random-bars",
    "shape",
    "doors",
    "gallery",
    "pan",
    "ferris",
    "conveyor",
    "rotate",
    "window",
    "orbit",
    "fly-through",
];

const SHAPES: &[&str] = &[
    "rect",
    "ellipse",
    "roundRect",
    "triangle",
    "rightTriangle",
    "diamond",
    "pentagon",
    "hexagon",
    "octagon",
    "star5",
    "arrowRight",
    "arrowLeft",
    "arrowUp",
    "arrowDown",
    "chevron",
    "parallelogram",
    "trapezoid",
    "plus",
    "heart",
    "speechBubble",
    "line",
];

/* ───────────────────────── 정의 ───────────────────────── */

fn slide_ref(desc: &str) -> Value {
    json!({ "type": ["integer", "string"], "description": desc })
}

fn frame_props(props: &mut Map<String, Value>) {
    for (k, d) in [
        ("x", "왼쪽 위 x (px)"),
        ("y", "왼쪽 위 y (px)"),
        ("w", "너비 (px)"),
        ("h", "높이 (px)"),
        ("rotation", "회전 (도, 시계 방향)"),
    ] {
        props.insert(k.into(), json!({ "type": "number", "description": d }));
    }
}

fn fill_schema() -> Value {
    json!({
        "description": "채우기: 색 문자열(\"#2563eb\", \"rgba(0,0,0,.5)\"), \"none\", 또는 그라디언트 {\"angle\": 135, \"colors\": [\"#0f172a\", \"#4338ca\"]}",
        "anyOf": [
            { "type": "string" },
            { "type": "object", "properties": {
                "angle": { "type": "number" },
                "colors": { "type": "array", "items": { "type": "string" }, "minItems": 2 }
            }, "required": ["colors"] }
        ]
    })
}

fn tool(name: &str, title: &str, description: &str, props: Value, required: &[&str], read_only: bool, destructive: bool) -> Value {
    json!({
        "name": name,
        "title": title,
        "description": description,
        "inputSchema": { "type": "object", "properties": props, "required": required },
        "annotations": { "title": title, "readOnlyHint": read_only, "destructiveHint": destructive, "openWorldHint": false },
    })
}

pub fn definitions() -> Vec<Value> {
    let text_style = |props: &mut Map<String, Value>| {
        props.insert("size".into(), json!({ "type": "number", "description": "글자 크기 (px)" }));
        props.insert("color".into(), json!({ "type": "string", "description": "글자 색" }));
        props.insert("bold".into(), json!({ "type": "boolean" }));
        props.insert("italic".into(), json!({ "type": "boolean" }));
        props.insert(
            "font".into(),
            json!({ "type": "string", "description": "글꼴 이름 (CSS font-family)" }),
        );
        props.insert(
            "align".into(),
            json!({ "type": "string", "enum": ["left", "center", "right", "justify"], "description": "문단 정렬" }),
        );
    };

    let mut add_text = Map::new();
    add_text.insert("slide".into(), slide_ref("슬라이드 번호(1부터) 또는 id"));
    add_text.insert(
        "text".into(),
        json!({ "type": "string", "description": "내용. 줄바꿈(\\n)마다 문단이 나뉩니다" }),
    );
    frame_props(&mut add_text);
    text_style(&mut add_text);
    add_text.insert(
        "verticalAlign".into(),
        json!({ "type": "string", "enum": ["top", "middle", "bottom"] }),
    );
    add_text.insert(
        "list".into(),
        json!({ "type": "string", "enum": ["bullet", "ordered"], "description": "모든 문단을 글머리 기호·번호 목록으로" }),
    );

    let mut add_shape = Map::new();
    add_shape.insert("slide".into(), slide_ref("슬라이드 번호(1부터) 또는 id"));
    add_shape.insert("shape".into(), json!({ "type": "string", "enum": SHAPES }));
    frame_props(&mut add_shape);
    add_shape.insert("fill".into(), fill_schema());
    add_shape.insert("radius".into(), json!({ "type": "number", "description": "모서리 둥글기 (px)" }));
    add_shape.insert("borderColor".into(), json!({ "type": "string" }));
    add_shape.insert("borderWidth".into(), json!({ "type": "number" }));
    add_shape.insert("opacity".into(), json!({ "type": "number", "minimum": 0, "maximum": 1 }));

    let mut add_image = Map::new();
    add_image.insert("slide".into(), slide_ref("슬라이드 번호(1부터) 또는 id"));
    add_image.insert(
        "path".into(),
        json!({ "type": "string", "description": "이 PC 의 그림 파일 경로 (png, jpg, webp, gif, bmp, svg)" }),
    );
    frame_props(&mut add_image);
    add_image.insert("alt".into(), json!({ "type": "string", "description": "대체 텍스트" }));

    let mut update = Map::new();
    update.insert("element".into(), json!({ "type": "string", "description": "요소 id" }));
    frame_props(&mut update);
    update.insert("fill".into(), fill_schema());
    update.insert("opacity".into(), json!({ "type": "number", "minimum": 0, "maximum": 1 }));
    update.insert("radius".into(), json!({ "type": "number" }));
    update.insert(
        "text".into(),
        json!({ "type": "string", "description": "텍스트 요소의 내용을 바꿈 (첫 글자의 서식을 이어받음)" }),
    );
    text_style(&mut update);

    let preset_enum: Vec<&str> = ANIM_PRESETS.iter().copied().chain(["none"]).collect();

    vec![
        tool(
            "open_deck",
            "문서 열기·새로 만들기",
            "프레젠테이션 파일을 엽니다 (.sflow, .json, SlideFlow 가 내보낸 .html, 또는 .pptx). create 가 true 면 새 문서를 만듭니다 (파일은 save_deck 때 씁니다).",
            json!({
                "path": { "type": "string", "description": "파일 경로" },
                "create": { "type": "boolean", "description": "새 문서 만들기 (path 는 나중에 저장할 경로)" },
                "title": { "type": "string", "description": "새 문서 제목" },
                "sample": { "type": "boolean", "description": "새 문서를 데모 슬라이드로 채움" },
                "discard": { "type": "boolean", "description": "지금 문서의 저장하지 않은 변경을 버리고 열기" }
            }),
            &[],
            false,
            false,
        ),
        tool(
            "save_deck",
            "저장",
            "열린 문서를 저장합니다. path 를 주면 그 경로(.sflow 또는 .json)에 저장하고 이후 기본 경로가 됩니다.",
            json!({ "path": { "type": "string" } }),
            &[],
            false,
            true,
        ),
        tool(
            "export_html",
            "HTML 로 내보내기",
            "브라우저에서 바로 발표할 수 있는 단일 HTML 파일로 내보냅니다. 내보낸 HTML 은 SlideFlow 에서 다시 열어 편집할 수 있습니다.",
            json!({
                "path": { "type": "string", "description": "출력 .html 경로 (기본: 문서 이름.html)" },
                "includeMemos": { "type": "boolean", "description": "슬라이드 메모(내보낸 HTML 소스의 주석)를 남길지 (기본 false). 발표자 노트는 항상 들어갑니다" }
            }),
            &[],
            false,
            true,
        ),
        tool(
            "deck_summary",
            "문서 요약",
            "제목, 슬라이드 크기, 테마, 슬라이드마다 요소 목록(id·종류·위치·텍스트 앞부분·애니메이션)을 보여 줍니다.",
            json!({}),
            &[],
            true,
            false,
        ),
        tool(
            "get_slide",
            "슬라이드 보기",
            "슬라이드 하나의 요소를 자세히 보여 줍니다. full 이 true 면 문서 JSON 그대로 돌려줍니다.",
            json!({ "slide": slide_ref("슬라이드 번호(1부터) 또는 id"), "full": { "type": "boolean" } }),
            &["slide"],
            true,
            false,
        ),
        tool(
            "get_element",
            "요소 보기",
            "요소 하나의 문서 JSON 을 돌려줍니다 (apply_commands 로 고칠 때 참고).",
            json!({ "element": { "type": "string" } }),
            &["element"],
            true,
            false,
        ),
        tool(
            "add_slide",
            "슬라이드 추가",
            "슬라이드를 추가합니다. title·body 를 주면 제목 상자와 본문 상자를 만들고 (본문은 줄마다 글머리 기호), copyFrom 을 주면 그 슬라이드를 복제합니다.",
            json!({
                "position": { "type": "integer", "description": "넣을 위치 (1부터, 기본: 맨 뒤)" },
                "title": { "type": "string" },
                "body": { "type": "string", "description": "본문. 줄바꿈마다 글머리 기호 항목" },
                "copyFrom": slide_ref("복제할 슬라이드 번호 또는 id"),
                "background": fill_schema()
            }),
            &[],
            false,
            false,
        ),
        tool(
            "delete_slide",
            "슬라이드 삭제",
            "슬라이드를 지웁니다 (마지막 한 장은 지울 수 없음).",
            json!({ "slide": slide_ref("슬라이드 번호(1부터) 또는 id") }),
            &["slide"],
            false,
            true,
        ),
        tool(
            "move_slide",
            "슬라이드 순서 바꾸기",
            "슬라이드를 다른 위치로 옮깁니다.",
            json!({ "slide": slide_ref("옮길 슬라이드"), "to": { "type": "integer", "description": "새 위치 (1부터)" } }),
            &["slide", "to"],
            false,
            false,
        ),
        tool(
            "add_text",
            "텍스트 상자 추가",
            "텍스트 상자를 추가하고 새 요소 id 를 돌려줍니다.",
            Value::Object(add_text),
            &["slide", "text"],
            false,
            false,
        ),
        tool(
            "add_shape",
            "도형 추가",
            "도형을 추가하고 새 요소 id 를 돌려줍니다. 글자가 필요하면 위에 add_text 로 상자를 겹치세요.",
            Value::Object(add_shape),
            &["slide", "shape"],
            false,
            false,
        ),
        tool(
            "add_image",
            "그림 추가",
            "이 PC 의 그림 파일을 문서에 넣습니다. h 를 빼면 그림 비율대로 맞춥니다.",
            Value::Object(add_image),
            &["slide", "path"],
            false,
            false,
        ),
        tool(
            "update_element",
            "요소 고치기",
            "요소의 위치·크기·회전, 채우기·투명도·모서리, 텍스트 내용과 서식을 바꿉니다. 준 항목만 바뀝니다.",
            Value::Object(update),
            &["element"],
            false,
            false,
        ),
        tool(
            "delete_element",
            "요소 삭제",
            "요소를 지웁니다.",
            json!({ "element": { "type": "string" } }),
            &["element"],
            false,
            true,
        ),
        tool(
            "set_animation",
            "애니메이션 넣기",
            "요소에 애니메이션을 더합니다 (기본: 슬라이드의 마지막 순서). replace 면 기존 것을 지우고, preset 이 \"none\" 이면 모두 지웁니다. \
             move-to 는 to 로 도착 상태(원래 자리 기준 이동량·배율·회전·투명도)를 줍니다.",
            json!({
                "element": { "type": "string" },
                "preset": { "type": "string", "enum": preset_enum },
                "trigger": { "type": "string", "enum": ["on-click", "with-previous", "after-previous"], "description": "기본 on-click" },
                "durationMs": { "type": "integer", "description": "재생 시간 (기본 600)" },
                "delayMs": { "type": "integer" },
                "replace": { "type": "boolean" },
                "color": { "type": "string", "description": "fill-color·font-color 의 바꿀 색 (예: #ef4444)" },
                "amount": { "type": "number", "description": "transparency 의 투명도 0~1 (기본 0.5)" },
                "sequence": { "type": "string", "enum": ["as-one", "by-paragraph"], "description": "텍스트를 단락별로 하나씩 (기본 as-one)" },
                "to": { "type": "object", "properties": {
                    "x": { "type": "number" }, "y": { "type": "number" },
                    "scaleX": { "type": "number" }, "scaleY": { "type": "number" },
                    "rotate": { "type": "number" }, "opacity": { "type": "number" }
                } }
            }),
            &["element", "preset"],
            false,
            false,
        ),
        tool(
            "set_transition",
            "화면 전환",
            "슬라이드로 들어올 때의 전환 효과를 정합니다. slide 가 \"all\" 이면 모든 슬라이드에.",
            json!({
                "slide": slide_ref("슬라이드 번호, id, 또는 \"all\""),
                "kind": { "type": "string", "enum": TRANSITIONS },
                "durationMs": { "type": "integer" },
                "direction": { "type": "string", "enum": ["from-right", "from-left", "from-bottom", "from-top"] },
                "advanceAfterMs": { "type": "integer", "description": "이 시간 뒤 자동으로 넘김 (0 이면 끔)" }
            }),
            &["slide", "kind"],
            false,
            false,
        ),
        tool(
            "set_background",
            "배경",
            "슬라이드 배경을 색이나 그라디언트로 정합니다. fill 이 \"none\" 이면 테마 배경을 따릅니다. slide 가 \"all\" 이면 모든 슬라이드에.",
            json!({ "slide": slide_ref("슬라이드 번호, id, 또는 \"all\""), "fill": fill_schema() }),
            &["slide", "fill"],
            false,
            false,
        ),
        tool(
            "set_notes",
            "발표자 노트",
            "슬라이드의 발표자 노트를 바꿉니다.",
            json!({ "slide": slide_ref("슬라이드 번호(1부터) 또는 id"), "notes": { "type": "string" } }),
            &["slide", "notes"],
            false,
            false,
        ),
        tool(
            "apply_commands",
            "코어 커맨드 실행",
            "다른 도구로 안 되는 편집(효과, 테마, 표·차트 내용 등)을 SlideFlow 코어 커맨드 JSON 으로 한 번에 적용합니다 (되돌리기 1단계). \
             형식 예: {\"type\": \"setFrames\", \"frames\": [[\"e3\", {\"x\": 100, \"y\": 80, \"w\": 400, \"h\": 200, \"rotation\": 0}]]}, \
             {\"type\": \"setEffects\", \"elementId\": \"e3\", \"effects\": [{\"type\": \"glass\", \"tint\": \"rgba(255,255,255,.15)\", \"blur\": 20}]}. \
             필드 이름은 camelCase, 종류는 \"type\" 입니다 (crates/slideflow-core/src/command.rs).",
            json!({ "commands": { "type": "array", "items": { "type": "object" }, "minItems": 1 } }),
            &["commands"],
            false,
            false,
        ),
        tool("undo", "되돌리기", "마지막 편집을 되돌립니다.", json!({}), &[], false, false),
        tool("redo", "다시 실행", "되돌린 편집을 다시 합니다.", json!({}), &[], false, false),
    ]
}

pub fn exists(name: &str) -> bool {
    definitions().iter().any(|t| t["name"] == name)
}

/* ───────────────────────── 인자 ───────────────────────── */

fn get<'a>(args: &'a Value, key: &str) -> Option<&'a Value> {
    args.get(key).filter(|v| !v.is_null())
}

fn opt_str<'a>(args: &'a Value, key: &str) -> ToolResult<Option<&'a str>> {
    match get(args, key) {
        None => Ok(None),
        Some(Value::String(s)) => Ok(Some(s)),
        Some(_) => Err(format!("{key} 는 문자열이어야 합니다")),
    }
}

fn req_str<'a>(args: &'a Value, key: &str) -> ToolResult<&'a str> {
    opt_str(args, key)?.ok_or_else(|| format!("{key} 가 필요합니다"))
}

fn opt_num(args: &Value, key: &str) -> ToolResult<Option<f32>> {
    match get(args, key) {
        None => Ok(None),
        Some(v) => v
            .as_f64()
            .filter(|x| x.is_finite() && x.abs() < 1e6)
            .map(|x| Some(x as f32))
            .ok_or_else(|| format!("{key} 는 숫자여야 합니다")),
    }
}

fn opt_u32(args: &Value, key: &str) -> ToolResult<Option<u32>> {
    match get(args, key) {
        None => Ok(None),
        Some(v) => v
            .as_u64()
            .filter(|x| *x <= 600_000)
            .map(|x| Some(x as u32))
            .ok_or_else(|| format!("{key} 는 0 이상 600000 이하 정수여야 합니다")),
    }
}

fn opt_bool(args: &Value, key: &str) -> ToolResult<Option<bool>> {
    match get(args, key) {
        None => Ok(None),
        Some(Value::Bool(b)) => Ok(Some(*b)),
        Some(_) => Err(format!("{key} 는 true/false 여야 합니다")),
    }
}

/// 슬라이드 참조 (1부터 세는 번호, 숫자 문자열, 또는 id) → id
fn slide_id(doc: &Presentation, v: Option<&Value>) -> ToolResult<String> {
    let v = v.ok_or("slide 가 필요합니다")?;
    let by_index = |n: u64| {
        doc.slides
            .get((n as usize).wrapping_sub(1))
            .map(|s| s.id.clone())
            .ok_or_else(|| format!("{n}번 슬라이드가 없습니다 (슬라이드 {}장)", doc.slides.len()))
    };
    match v {
        Value::Number(n) => by_index(n.as_u64().ok_or("슬라이드 번호는 1 이상 정수입니다")?),
        Value::String(s) => {
            if doc.slide(s).is_some() {
                Ok(s.clone())
            } else if let Ok(n) = s.trim().parse::<u64>() {
                by_index(n)
            } else {
                Err(format!("슬라이드 {s} 가 없습니다"))
            }
        }
        _ => Err("slide 는 번호나 id 여야 합니다".into()),
    }
}

/// "all" 이면 모든 슬라이드
fn slide_ids(doc: &Presentation, v: Option<&Value>) -> ToolResult<Vec<String>> {
    if v.and_then(Value::as_str) == Some("all") {
        return Ok(doc.slides.iter().map(|s| s.id.clone()).collect());
    }
    Ok(vec![slide_id(doc, v)?])
}

fn element<'a>(doc: &'a Presentation, args: &Value) -> ToolResult<&'a Element> {
    let id = req_str(args, "element")?;
    doc.element(id).ok_or_else(|| format!("요소 {id} 가 없습니다"))
}

/// 채우기 인자 → 모델 JSON (`Fill`/`Background` 공통 모양). None = "none"
fn fill_json(v: &Value) -> ToolResult<Option<Value>> {
    match v {
        Value::String(s) if s.trim().eq_ignore_ascii_case("none") => Ok(None),
        Value::String(s) if !s.trim().is_empty() && s.len() <= 200 => Ok(Some(json!({ "type": "solid", "color": s.trim() }))),
        Value::Object(o) => {
            let colors: Vec<&str> = o
                .get("colors")
                .and_then(Value::as_array)
                .map(|a| a.iter().filter_map(Value::as_str).collect())
                .unwrap_or_default();
            if colors.len() < 2 || colors.len() > 16 {
                return Err("그라디언트 colors 는 색 2~16개입니다".into());
            }
            let angle = o.get("angle").and_then(Value::as_f64).unwrap_or(135.0);
            let last = (colors.len() - 1) as f64;
            let stops: Vec<Value> = colors
                .iter()
                .enumerate()
                .map(|(i, c)| json!({ "color": c, "offset": i as f64 / last }))
                .collect();
            Ok(Some(json!({ "type": "linearGradient", "angle": angle, "stops": stops })))
        }
        _ => Err("fill 은 색 문자열, \"none\", 또는 {angle, colors} 입니다".into()),
    }
}

fn parse<T: serde::de::DeserializeOwned>(v: Value, what: &str) -> ToolResult<T> {
    serde_json::from_value(v).map_err(|e| format!("{what} 형식 오류: {e}"))
}

fn to_value<T: serde::Serialize>(t: &T) -> Value {
    serde_json::to_value(t).unwrap_or(Value::Null)
}

/* ───────────────────────── 요약 ───────────────────────── */

fn text_of(t: &TextContent) -> String {
    t.paragraphs
        .iter()
        .map(|p| p.runs.iter().map(|r| r.text.as_str()).collect::<String>())
        .collect::<Vec<_>>()
        .join("\n")
}

fn kind_name(c: &Content) -> &'static str {
    match c {
        Content::Text(_) => "text",
        Content::Shape { .. } => "shape",
        Content::Path(_) => "path",
        Content::Image { .. } => "image",
        Content::Ink { .. } => "ink",
        Content::Icon { .. } => "icon",
        Content::Video { .. } => "video",
        Content::Audio { .. } => "audio",
        Content::Table(_) => "table",
        Content::Chart(_) => "chart",
        Content::Diagram(_) => "diagram",
        Content::Equation(_) => "equation",
        Content::Model3d(_) => "model3d",
        Content::Code(_) => "code",
        Content::Zoom(_) => "zoom",
        Content::Cameo(_) => "cameo",
        Content::Frame(_) => "frame",
    }
}

fn round1(x: f32) -> f64 {
    (x as f64 * 10.0).round() / 10.0
}

fn element_summary(el: &Element) -> Value {
    let f = el.frame;
    let mut o = json!({
        "id": el.id,
        "kind": kind_name(&el.content),
        "frame": { "x": round1(f.x), "y": round1(f.y), "w": round1(f.w), "h": round1(f.h), "rotation": round1(f.rotation) },
    });
    match &el.content {
        Content::Text(t) => {
            let text = text_of(t);
            let short: String = text.chars().take(120).collect();
            o["text"] = json!(if short.len() < text.len() { format!("{short}…") } else { short });
        }
        Content::Shape { shape, .. } => o["shape"] = to_value(shape),
        Content::Image { alt, .. } if !alt.is_empty() => o["alt"] = json!(alt),
        _ => {}
    }
    if !el.animations.is_empty() {
        o["animations"] = el
            .animations
            .iter()
            .map(|a| json!({ "preset": a.preset, "trigger": a.trigger, "order": a.order }))
            .collect();
    }
    if !el.effects.is_empty() {
        o["effects"] = el.effects.iter().map(|e| to_value(e)["type"].clone()).collect();
    }
    o
}

fn slide_summary(doc: &Presentation, i: usize, s: &Slide) -> Value {
    let _ = doc;
    let mut o = json!({
        "number": i + 1,
        "id": s.id,
        "elements": s.elements.iter().map(element_summary).collect::<Vec<_>>(),
    });
    if s.transition.kind != slideflow_core::model::TransitionKind::None {
        o["transition"] = to_value(&s.transition.kind);
    }
    if let Some(bg) = &s.background {
        o["background"] = to_value(bg);
    }
    if !s.notes.is_empty() {
        o["notes"] = json!(s.notes);
    }
    if s.hidden {
        o["hidden"] = json!(true);
    }
    o
}

fn pretty(v: &Value) -> String {
    serde_json::to_string_pretty(v).unwrap_or_default()
}

/* ───────────────────────── 요소 만들기 ───────────────────────── */

fn frame_from(args: &Value, d: [f32; 4]) -> ToolResult<Value> {
    let w = opt_num(args, "w")?.unwrap_or(d[2]);
    let h = opt_num(args, "h")?.unwrap_or(d[3]);
    if w <= 0.0 || h <= 0.0 {
        return Err("w, h 는 0보다 커야 합니다".into());
    }
    Ok(json!({
        "x": opt_num(args, "x")?.unwrap_or(d[0]),
        "y": opt_num(args, "y")?.unwrap_or(d[1]),
        "w": w,
        "h": h,
        "rotation": opt_num(args, "rotation")?.unwrap_or(0.0),
    }))
}

fn run_json(args: &Value, text: &str, default_size: f32, default_color: &str) -> ToolResult<Value> {
    let mut r = json!({
        "text": text,
        "size": opt_num(args, "size")?.unwrap_or(default_size),
        "color": opt_str(args, "color")?.unwrap_or(default_color),
    });
    if opt_bool(args, "bold")? == Some(true) {
        r["bold"] = json!(true);
    }
    if opt_bool(args, "italic")? == Some(true) {
        r["italic"] = json!(true);
    }
    if let Some(f) = opt_str(args, "font")? {
        r["font"] = json!(f);
    }
    Ok(r)
}

fn check_enum(v: Option<&str>, allowed: &[&str], key: &str) -> ToolResult<()> {
    match v {
        Some(s) if !allowed.contains(&s) => Err(format!("{key} 는 {} 중 하나입니다", allowed.join(", "))),
        _ => Ok(()),
    }
}

fn text_element(args: &Value, doc: &Presentation, default_frame: [f32; 4], default_size: f32) -> ToolResult<Element> {
    let text = req_str(args, "text")?;
    let align = opt_str(args, "align")?;
    check_enum(align, &["left", "center", "right", "justify"], "align")?;
    let list = opt_str(args, "list")?;
    check_enum(list, &["bullet", "ordered"], "list")?;
    let valign = opt_str(args, "verticalAlign")?;
    check_enum(valign, &["top", "middle", "bottom"], "verticalAlign")?;
    let color = doc.theme.colors.first().map(String::as_str).unwrap_or("#111827");
    let mut paragraphs = vec![];
    for line in text.split('\n') {
        let mut p = json!({ "runs": [run_json(args, line, default_size, color)?], "align": align.unwrap_or("left") });
        if let Some(l) = list {
            p["list"] = json!(l);
        }
        paragraphs.push(p);
    }
    parse(
        json!({
            "id": "",
            "frame": frame_from(args, default_frame)?,
            "style": { "opacity": 1.0 },
            "content": { "type": "text", "paragraphs": paragraphs, "verticalAlign": valign.unwrap_or("top") },
        }),
        "텍스트 요소",
    )
}

fn insert(session: &mut Session, slide: String, element: Element) -> ToolResult<String> {
    session.apply(Command::InsertElement {
        slide_id: slide.clone(),
        index: None,
        element,
    })?;
    // InsertElement 는 맨 위에 넣는다
    let doc = session.doc()?;
    Ok(doc
        .slide(&slide)
        .and_then(|s| s.elements.last())
        .map(|e| e.id.clone())
        .unwrap_or_default())
}

fn mime_for(path: &Path, bytes: &[u8]) -> ToolResult<(&'static str, Option<(u32, u32)>)> {
    let lower = path.to_string_lossy().to_ascii_lowercase();
    if lower.ends_with(".svg") {
        return Ok(("image/svg+xml", None));
    }
    let reader = image::ImageReader::new(std::io::Cursor::new(bytes))
        .with_guessed_format()
        .map_err(|e| format!("그림을 읽을 수 없습니다: {e}"))?;
    let mime = match reader.format() {
        Some(image::ImageFormat::Png) => "image/png",
        Some(image::ImageFormat::Jpeg) => "image/jpeg",
        Some(image::ImageFormat::WebP) => "image/webp",
        Some(image::ImageFormat::Gif) => "image/gif",
        Some(image::ImageFormat::Bmp) => "image/bmp",
        _ => return Err("지원하는 그림 형식은 png, jpg, webp, gif, bmp, svg 입니다".into()),
    };
    let dims = reader.into_dimensions().ok();
    Ok((mime, dims))
}

/* ───────────────────────── 실행 ───────────────────────── */

pub fn call(session: &mut Session, name: &str, args: &Value) -> ToolResult<String> {
    if !args.is_object() {
        return Err("arguments 는 객체여야 합니다".into());
    }
    match name {
        "open_deck" => open_deck(session, args),
        "save_deck" => {
            let path = opt_str(args, "path")?.map(PathBuf::from);
            let saved = session.save(path.as_deref())?;
            Ok(format!("저장했습니다: {}", saved.display()))
        }
        "export_html" => {
            let path = opt_str(args, "path")?.map(PathBuf::from);
            let memos = opt_bool(args, "includeMemos")?.unwrap_or(false);
            let (p, n) = session.export_html(path.as_deref(), memos)?;
            Ok(format!(
                "내보냈습니다: {} ({} KB). 브라우저에서 열면 바로 발표할 수 있습니다.",
                p.display(),
                n.div_ceil(1024)
            ))
        }
        "deck_summary" => {
            let deck = session.deck()?;
            let doc = deck.editor.doc();
            let v = json!({
                "title": doc.meta.title,
                "path": deck.path.as_ref().map(|p| p.display().to_string()),
                "unsavedChanges": deck.editor.is_dirty(),
                "size": { "width": doc.meta.size.width, "height": doc.meta.size.height },
                "theme": {
                    "name": doc.theme.name,
                    "colors": doc.theme.colors,
                    "headingFont": doc.theme.fonts.heading.family,
                    "bodyFont": doc.theme.fonts.body.family,
                    "background": doc.theme.background,
                },
                "fonts": doc.fonts.iter().map(|f| f.family.clone()).collect::<Vec<_>>(),
                "slides": doc.slides.iter().enumerate().map(|(i, s)| slide_summary(doc, i, s)).collect::<Vec<_>>(),
            });
            Ok(pretty(&v))
        }
        "get_slide" => {
            let doc = session.doc()?;
            let id = slide_id(doc, get(args, "slide"))?;
            let i = doc.slide_index(&id).unwrap_or(0);
            let s = &doc.slides[i];
            if opt_bool(args, "full")?.unwrap_or(false) {
                Ok(pretty(&to_value(s)))
            } else {
                Ok(pretty(&slide_summary(doc, i, s)))
            }
        }
        "get_element" => Ok(pretty(&to_value(element(session.doc()?, args)?))),
        "add_slide" => add_slide(session, args),
        "delete_slide" => {
            let id = slide_id(session.doc()?, get(args, "slide"))?;
            session.apply(Command::DeleteSlide { slide_id: id.clone() })?;
            Ok(format!("슬라이드 {id} 를 지웠습니다"))
        }
        "move_slide" => {
            let doc = session.doc()?;
            let id = slide_id(doc, get(args, "slide"))?;
            let to = opt_u32(args, "to")?.ok_or("to 가 필요합니다")?;
            if to == 0 || to as usize > doc.slides.len() {
                return Err(format!("to 는 1~{} 입니다", doc.slides.len()));
            }
            session.apply(Command::MoveSlide {
                slide_id: id.clone(),
                to_index: to as usize - 1,
            })?;
            Ok(format!("슬라이드 {id} 를 {to}번째로 옮겼습니다"))
        }
        "add_text" => {
            let doc = session.doc()?;
            let slide = slide_id(doc, get(args, "slide"))?;
            let (w, h) = (doc.meta.size.width as f32, doc.meta.size.height as f32);
            let el = text_element(args, doc, [w * 0.1, h * 0.15, w * 0.8, h * 0.2], 40.0)?;
            let id = insert(session, slide, el)?;
            Ok(format!("텍스트 상자 {id} 를 넣었습니다"))
        }
        "add_shape" => {
            let doc = session.doc()?;
            let slide = slide_id(doc, get(args, "slide"))?;
            let shape = req_str(args, "shape")?;
            check_enum(Some(shape), SHAPES, "shape")?;
            let accent = doc.theme.colors.get(1).map(String::as_str).unwrap_or("#2563eb").to_string();
            let (w, h) = (doc.meta.size.width as f32, doc.meta.size.height as f32);
            let fill = match get(args, "fill") {
                Some(v) => fill_json(v)?,
                None => Some(json!({ "type": "solid", "color": accent })),
            };
            let mut style = json!({
                "opacity": opt_num(args, "opacity")?.unwrap_or(1.0).clamp(0.0, 1.0),
                "radius": opt_num(args, "radius")?.unwrap_or(0.0).max(0.0),
                "fill": fill.unwrap_or(json!({ "type": "none" })),
            });
            if let Some(c) = opt_str(args, "borderColor")? {
                style["border"] = json!({ "color": c, "width": opt_num(args, "borderWidth")?.unwrap_or(2.0).max(0.0) });
            }
            let el = parse(
                json!({
                    "id": "",
                    "frame": frame_from(args, [w * 0.4, h * 0.35, w * 0.2, h * 0.3])?,
                    "style": style,
                    "content": { "type": "shape", "shape": shape },
                }),
                "도형",
            )?;
            let id = insert(session, slide, el)?;
            Ok(format!("도형 {id} 를 넣었습니다"))
        }
        "add_image" => add_image(session, args),
        "update_element" => update_element(session, args),
        "delete_element" => {
            let id = element(session.doc()?, args)?.id.clone();
            session.apply(Command::DeleteElement { element_id: id.clone() })?;
            Ok(format!("요소 {id} 를 지웠습니다"))
        }
        "set_animation" => set_animation(session, args),
        "set_transition" => {
            let doc = session.doc()?;
            let ids = slide_ids(doc, get(args, "slide"))?;
            let kind = req_str(args, "kind")?;
            check_enum(Some(kind), TRANSITIONS, "kind")?;
            let kind = parse(json!(kind), "kind")?;
            let direction = match opt_str(args, "direction")? {
                Some(d) => Some(parse(json!(d), "direction")?),
                None => None,
            };
            let mut cmds = vec![];
            for id in &ids {
                let mut t: Transition = doc.slide(id).map(|s| s.transition.clone()).unwrap_or_default();
                t.kind = kind;
                if let Some(ms) = opt_u32(args, "durationMs")? {
                    t.duration_ms = ms;
                }
                if let Some(d) = direction {
                    t.direction = d;
                }
                if let Some(ms) = opt_u32(args, "advanceAfterMs")? {
                    t.advance_after_ms = (ms > 0).then_some(ms);
                }
                cmds.push(Command::SetSlideTransition {
                    slide_id: id.clone(),
                    transition: t,
                });
            }
            session.apply(Command::Batch { commands: cmds })?;
            Ok(format!("전환을 {}장에 적용했습니다", ids.len()))
        }
        "set_background" => {
            let doc = session.doc()?;
            let ids = slide_ids(doc, get(args, "slide"))?;
            let bg: Option<Background> = match fill_json(get(args, "fill").ok_or("fill 이 필요합니다")?)? {
                Some(v) => Some(parse(v, "배경")?),
                None => None,
            };
            let cmds = ids
                .iter()
                .map(|id| Command::SetSlideBackground {
                    slide_id: id.clone(),
                    background: bg.clone(),
                })
                .collect();
            session.apply(Command::Batch { commands: cmds })?;
            Ok(format!("배경을 {}장에 적용했습니다", ids.len()))
        }
        "set_notes" => {
            let id = slide_id(session.doc()?, get(args, "slide"))?;
            let notes = req_str(args, "notes")?.to_string();
            session.apply(Command::SetSlideNotes {
                slide_id: id.clone(),
                notes,
            })?;
            Ok(format!("슬라이드 {id} 의 노트를 바꿨습니다"))
        }
        "apply_commands" => {
            let list = get(args, "commands")
                .and_then(Value::as_array)
                .ok_or("commands 배열이 필요합니다")?;
            if list.is_empty() || list.len() > 500 {
                return Err("commands 는 1~500개입니다".into());
            }
            let commands: Vec<Command> = list
                .iter()
                .enumerate()
                .map(|(i, c)| parse(c.clone(), &format!("commands[{i}]")))
                .collect::<ToolResult<_>>()?;
            let n = commands.len();
            session.apply(Command::Batch { commands })?;
            Ok(format!("커맨드 {n}개를 적용했습니다 (undo 한 번으로 되돌릴 수 있음)"))
        }
        "undo" => {
            let deck = session.deck_mut()?;
            Ok(if deck.editor.undo() {
                "되돌렸습니다"
            } else {
                "되돌릴 편집이 없습니다"
            }
            .into())
        }
        "redo" => {
            let deck = session.deck_mut()?;
            Ok(if deck.editor.redo() {
                "다시 했습니다"
            } else {
                "다시 할 편집이 없습니다"
            }
            .into())
        }
        other => Err(format!("알 수 없는 도구: {other}")),
    }
}

fn open_deck(session: &mut Session, args: &Value) -> ToolResult<String> {
    if session.is_dirty() && opt_bool(args, "discard")? != Some(true) {
        return Err("지금 문서에 저장하지 않은 변경이 있습니다. save_deck 으로 저장하거나 discard: true 로 다시 부르세요.".into());
    }
    let path = opt_str(args, "path")?.map(PathBuf::from);
    if opt_bool(args, "create")? == Some(true) {
        let mut doc = if opt_bool(args, "sample")? == Some(true) {
            sample::demo()
        } else {
            Presentation::new("새 프레젠테이션")
        };
        if let Some(t) = opt_str(args, "title")? {
            doc.meta.title = t.to_string();
        }
        if let Some(p) = &path
            && p.exists()
        {
            return Err(format!("{} 가 이미 있습니다. 열려면 create 없이 부르세요.", p.display()));
        }
        let n = doc.slides.len();
        session.create(doc, path.clone());
        return Ok(format!(
            "새 문서를 만들었습니다 (슬라이드 {n}장){}. 저장하려면 save_deck 을 부르세요.",
            path.map(|p| format!(", 저장 경로: {}", p.display())).unwrap_or_default()
        ));
    }
    let path = path.ok_or("path 가 필요합니다 (새 문서는 create: true)")?;
    session.open(&path)?;
    let doc = session.doc()?;
    Ok(format!(
        "열었습니다: {} — \"{}\", 슬라이드 {}장, 크기 {}x{}",
        path.display(),
        doc.meta.title,
        doc.slides.len(),
        doc.meta.size.width,
        doc.meta.size.height
    ))
}

fn add_slide(session: &mut Session, args: &Value) -> ToolResult<String> {
    let doc = session.doc()?;
    let index = match opt_u32(args, "position")? {
        Some(0) => return Err("position 은 1부터입니다".into()),
        Some(p) => Some((p as usize - 1).min(doc.slides.len())),
        None => None,
    };
    let mut slide = match get(args, "copyFrom") {
        Some(v) => {
            let src = slide_id(doc, Some(v))?;
            let mut s = doc.slide(&src).cloned().expect("확인됨");
            s.id.clear();
            // 요소 id 는 InsertSlide 가 겹치면 새로 매긴다. 그룹은 옛 id 를 가리키므로 뺀다.
            for e in &mut s.elements {
                e.id.clear();
            }
            s.groups.clear();
            s
        }
        None => Slide::new(String::new()),
    };
    if let Some(v) = get(args, "background") {
        slide.background = match fill_json(v)? {
            Some(b) => Some(parse(b, "배경")?),
            None => None,
        };
    }
    let (w, h) = (doc.meta.size.width as f32, doc.meta.size.height as f32);
    if let Some(title) = opt_str(args, "title")? {
        let a = json!({ "text": title, "bold": true, "x": w * 0.0625, "y": h * 0.074, "w": w * 0.875, "h": h * 0.15, "verticalAlign": "middle" });
        slide.elements.push(text_element(&a, doc, [0.0; 4], (h * 0.067).round())?);
    }
    if let Some(body) = opt_str(args, "body")? {
        let top = if slide.elements.is_empty() { 0.1 } else { 0.26 };
        let a = json!({ "text": body, "list": "bullet", "x": w * 0.0625, "y": h * top, "w": w * 0.875, "h": h * (0.9 - top) });
        slide.elements.push(text_element(&a, doc, [0.0; 4], (h * 0.037).round())?);
    }
    session.apply(Command::InsertSlide { index, slide })?;
    let doc = session.doc()?;
    let pos = index.unwrap_or(doc.slides.len() - 1);
    let s = &doc.slides[pos];
    let ids: Vec<&str> = s.elements.iter().map(|e| e.id.as_str()).collect();
    Ok(format!(
        "{}번째에 슬라이드 {} 를 넣었습니다{}",
        pos + 1,
        s.id,
        if ids.is_empty() {
            String::new()
        } else {
            format!(" (요소: {})", ids.join(", "))
        }
    ))
}

fn add_image(session: &mut Session, args: &Value) -> ToolResult<String> {
    let doc = session.doc()?;
    let slide = slide_id(doc, get(args, "slide"))?;
    let path = PathBuf::from(req_str(args, "path")?);
    let bytes = std::fs::read(&path).map_err(|e| format!("{} 를 읽을 수 없습니다: {e}", path.display()))?;
    if bytes.len() > 50 * 1024 * 1024 {
        return Err("그림 파일이 50MB 보다 큽니다".into());
    }
    let (mime, dims) = mime_for(&path, &bytes)?;
    let (sw, sh) = (doc.meta.size.width as f32, doc.meta.size.height as f32);
    let ratio = dims.map(|(w, h)| h as f32 / w.max(1) as f32).unwrap_or(0.75);
    let w = opt_num(args, "w")?.unwrap_or_else(|| (sw * 0.5).min(dims.map(|d| d.0 as f32).unwrap_or(sw)));
    let h = opt_num(args, "h")?.unwrap_or(w * ratio);
    let mut frame_args = args.clone();
    frame_args["w"] = json!(w);
    frame_args["h"] = json!(h);
    let frame = frame_from(&frame_args, [(sw - w) / 2.0, (sh - h) / 2.0, w, h])?;
    let alt = opt_str(args, "alt")?.unwrap_or_default().to_string();
    let deck = session.deck_mut()?;
    let assets = &mut deck.assets;
    let asset = deck
        .editor
        .mutate_untracked(|doc| register_asset(doc, assets, AssetKind::Image, mime, bytes, dims));
    let el = parse(
        json!({
            "id": "",
            "frame": frame,
            "style": { "opacity": 1.0 },
            "content": { "type": "image", "assetId": asset.id, "alt": alt },
        }),
        "그림",
    )?;
    let id = insert(session, slide, el)?;
    Ok(format!("그림 {id} 를 넣었습니다"))
}

fn update_element(session: &mut Session, args: &Value) -> ToolResult<String> {
    let doc = session.doc()?;
    let el = element(doc, args)?.clone();
    let mut cmds = vec![];
    let mut changed = vec![];

    let mut f = el.frame;
    for (key, slot) in [
        ("x", &mut f.x),
        ("y", &mut f.y),
        ("w", &mut f.w),
        ("h", &mut f.h),
        ("rotation", &mut f.rotation),
    ] {
        if let Some(v) = opt_num(args, key)? {
            *slot = v;
        }
    }
    if f != el.frame {
        if f.w <= 0.0 || f.h <= 0.0 {
            return Err("w, h 는 0보다 커야 합니다".into());
        }
        cmds.push(Command::SetFrames {
            frames: vec![(el.id.clone(), f)],
        });
        changed.push("위치·크기");
    }

    let mut style = el.style.clone();
    if let Some(v) = get(args, "fill") {
        style.fill = match fill_json(v)? {
            Some(f) => parse(f, "fill")?,
            None => Default::default(),
        };
    }
    if let Some(o) = opt_num(args, "opacity")? {
        style.opacity = o.clamp(0.0, 1.0);
    }
    if let Some(r) = opt_num(args, "radius")? {
        style.radius = r.max(0.0);
    }
    if style != el.style {
        cmds.push(Command::SetStyle {
            element_id: el.id.clone(),
            style,
        });
        changed.push("서식");
    }

    let wants_text = ["text", "size", "color", "bold", "italic", "font", "align"]
        .iter()
        .any(|k| get(args, k).is_some());
    if wants_text {
        let Content::Text(t) = &el.content else {
            return Err(format!("{} 는 텍스트 요소가 아닙니다 ({})", el.id, kind_name(&el.content)));
        };
        let align = opt_str(args, "align")?;
        check_enum(align, &["left", "center", "right", "justify"], "align")?;
        let mut t = t.clone();
        if let Some(text) = opt_str(args, "text")? {
            let first = t.paragraphs.first().cloned().unwrap_or_default();
            let template = first.runs.first().cloned().unwrap_or_default();
            t.paragraphs = text
                .split('\n')
                .map(|line| Paragraph {
                    runs: vec![slideflow_core::model::Run {
                        text: line.to_string(),
                        ..template.clone()
                    }],
                    ..first.clone()
                })
                .collect();
        }
        let size = opt_num(args, "size")?;
        let color = opt_str(args, "color")?;
        let bold = opt_bool(args, "bold")?;
        let italic = opt_bool(args, "italic")?;
        let font = opt_str(args, "font")?;
        let align = match align {
            Some(a) => Some(parse(json!(a), "align")?),
            None => None,
        };
        for p in &mut t.paragraphs {
            if let Some(a) = align {
                p.align = a;
            }
            for r in &mut p.runs {
                if let Some(s) = size {
                    r.size = Some(s.max(1.0));
                }
                if let Some(c) = color {
                    r.color = Some(c.to_string());
                }
                if let Some(b) = bold {
                    r.bold = b;
                }
                if let Some(i) = italic {
                    r.italic = i;
                }
                if let Some(f) = font {
                    r.font = Some(f.to_string());
                }
            }
        }
        cmds.push(Command::SetTextContent {
            element_id: el.id.clone(),
            content: t,
        });
        changed.push("텍스트");
    }

    if cmds.is_empty() {
        return Err(
            "바꿀 항목이 없습니다 (x, y, w, h, rotation, fill, opacity, radius, text, size, color, bold, italic, font, align)".into(),
        );
    }
    session.apply(Command::Batch { commands: cmds })?;
    Ok(format!("{} 의 {} 를 바꿨습니다", el.id, changed.join(", ")))
}

fn set_animation(session: &mut Session, args: &Value) -> ToolResult<String> {
    let doc = session.doc()?;
    let el = element(doc, args)?.clone();
    let preset = req_str(args, "preset")?;
    if preset == "none" {
        session.apply(Command::SetAnimations {
            element_id: el.id.clone(),
            animations: vec![],
        })?;
        return Ok(format!("{} 의 애니메이션을 모두 지웠습니다", el.id));
    }
    check_enum(Some(preset), ANIM_PRESETS, "preset")?;
    let preset: AnimPreset = parse(json!(preset), "preset")?;
    let trigger = opt_str(args, "trigger")?.unwrap_or("on-click");
    check_enum(Some(trigger), &["on-click", "with-previous", "after-previous"], "trigger")?;
    let to = match get(args, "to") {
        Some(v) => {
            let t: MoveTarget = parse(v.clone(), "to")?;
            if !t.is_valid() {
                return Err("to 값이 범위를 벗어났습니다 (배율 0~100, 투명도 0~1)".into());
            }
            Some(t)
        }
        None if preset == AnimPreset::MoveTo => return Err("move-to 는 to 가 필요합니다 (예: {\"x\": 300, \"y\": 0})".into()),
        None => None,
    };
    let replace = opt_bool(args, "replace")?.unwrap_or(false);
    // 슬라이드의 마지막 순서 다음에
    let (si, _) = doc.locate_element(&el.id).expect("확인됨");
    let next_order = doc
        .slide_at(si)
        .elements
        .iter()
        .filter(|e| !(replace && e.id == el.id))
        .flat_map(|e| e.animations.iter().map(|a| a.order + 1))
        .max()
        .unwrap_or(0);
    let anim = Animation {
        preset,
        trigger: parse(json!(trigger), "trigger")?,
        delay_ms: opt_u32(args, "delayMs")?.unwrap_or(0),
        duration_ms: opt_u32(args, "durationMs")?.unwrap_or(600).max(1),
        easing: Default::default(),
        order: next_order,
        to,
        color: opt_str(args, "color")?.map(str::to_string),
        amount: match get(args, "amount") {
            Some(v) => {
                let a = v.as_f64().ok_or("amount 는 0~1 숫자입니다")? as f32;
                if !(0.0..=1.0).contains(&a) {
                    return Err("amount 는 0~1 사이여야 합니다".into());
                }
                Some(a)
            }
            None => None,
        },
        sequence: match opt_str(args, "sequence")? {
            Some(s) => {
                check_enum(Some(s), &["as-one", "by-paragraph", "by-word", "by-letter"], "sequence")?;
                parse(json!(s), "sequence")?
            }
            None => Default::default(),
        },
        bookmark_trigger: None,
        sound: Default::default(),
        reverse_order: false,
        more: Default::default(),
    };
    let mut animations = if replace { vec![] } else { el.animations.clone() };
    animations.push(anim);
    let n = animations.len();
    session.apply(Command::SetAnimations {
        element_id: el.id.clone(),
        animations,
    })?;
    Ok(format!("{} 에 애니메이션을 넣었습니다 (이 요소의 애니메이션 {n}개)", el.id))
}

//! 폴더형 웹사이트 내보내기 (`.zip`).
//!
//! 단일 HTML 과 같은 마크업을 쓰되, 파일을 나눈다.
//!
//! ```text
//! index.html          마크업만 (슬라이드·개체의 style 속성 없음)
//! css/slideflow.css   런타임·효과 CSS
//! css/style.css       글꼴, 테마 변수, 슬라이드·개체별 규칙
//! js/slideflow.js     런타임
//! js/effects.js       쓰인 효과 모듈 (없으면 생략)
//! js/app.js           사용자 스크립트 (프론트엔드 모드, 없으면 생략)
//! assets/…            그림·비디오·오디오·3D 모델 원본
//! slideflow.json      (embed_source 일 때) 다시 열기용 원본 문서
//! ```

use std::cell::RefCell;
use std::collections::BTreeMap;
use std::fmt::Write as _;
use std::io::{Seek, Write};

use super::effects;
use super::html::{
    AssetResolver, ExportOptions, RUNTIME_CSS, RUNTIME_JS, TOOLS_CSS, TOOLS_JS, deck_css, push_head_meta, render_deck_markup, source_json,
    without_memos,
};
use crate::assets::AssetStore;
use crate::model::{Asset, Presentation};

/// zip 안의 파일 하나.
#[derive(Debug, Clone, PartialEq)]
pub struct SiteFile {
    /// zip 안 경로 (`/` 구분, 상대 경로).
    pub path: String,
    pub bytes: Vec<u8>,
}

/// 에셋을 `assets/` 아래 상대 경로로 가리키고, 실제로 쓰인 에셋을 모은다.
struct FileResolver<'a> {
    store: &'a dyn AssetStore,
    used: RefCell<BTreeMap<String, String>>,
}

impl AssetResolver for FileResolver<'_> {
    fn url(&self, asset: &Asset) -> Option<String> {
        self.store.get(&asset.path)?;
        let name = asset_file_name(asset);
        self.used.borrow_mut().insert(name.clone(), asset.path.clone());
        Some(name)
    }
    fn bytes(&self, asset: &Asset) -> Option<&[u8]> {
        self.store.get(&asset.path)
    }
}

/// `assets/<id>.<확장자>`. id 와 확장자는 영문·숫자·`-`·`_` 만 남긴다 (zip 경로 탈출 방지).
fn asset_file_name(asset: &Asset) -> String {
    let clean = |s: &str| {
        s.chars()
            .filter(|c| c.is_ascii_alphanumeric() || *c == '-' || *c == '_')
            .collect::<String>()
    };
    let mut id = clean(&asset.id);
    if id.is_empty() {
        id = "asset".into();
    }
    let ext = asset
        .path
        .rsplit_once('.')
        .map(|(_, e)| clean(e).to_ascii_lowercase())
        .filter(|e| !e.is_empty() && e.len() <= 8)
        .unwrap_or_else(|| ext_from_mime(&asset.mime).to_string());
    if ext.is_empty() {
        format!("assets/{id}")
    } else {
        format!("assets/{id}.{ext}")
    }
}

fn ext_from_mime(mime: &str) -> &'static str {
    match mime {
        "image/png" => "png",
        "image/jpeg" => "jpg",
        "image/gif" => "gif",
        "image/webp" => "webp",
        "image/svg+xml" => "svg",
        "video/mp4" => "mp4",
        "video/webm" | "audio/webm" => "webm",
        "audio/mpeg" => "mp3",
        "audio/wav" => "wav",
        "audio/ogg" => "ogg",
        "model/gltf-binary" => "glb",
        _ => "",
    }
}

/// 폴더형 웹사이트 파일 목록을 만든다. 순서는 zip 에 쓰는 순서와 같다.
pub fn render_site(doc: &Presentation, store: &dyn AssetStore, opts: &ExportOptions) -> Vec<SiteFile> {
    let stripped;
    let doc = if opts.include_memos {
        doc
    } else {
        stripped = without_memos(doc);
        &stripped
    };
    let resolver = FileResolver {
        store,
        used: RefCell::new(BTreeMap::new()),
    };
    let mut markup = render_deck_markup(doc, &resolver);
    // 디자인 토큰은 슬라이드마다 두지 않고 :root 하나로
    let tokens = crate::tokens::slide_css(doc);
    if !tokens.is_empty() {
        markup = markup.replace(&super::html::esc_attr(&tokens), "");
    }
    // 반응형 @media 규칙·상태 스타일은 style.css 로 옮긴다
    let media = cut_style_block(&mut markup, "<style data-sf-responsive>");
    let states = cut_style_block(&mut markup, "<style data-sf-states>");
    let (markup, rules) = extract_styles(&markup);
    let fx_css = {
        let mut s = String::new();
        effects::push_css(&mut s, doc);
        s
    };
    let fx_js = if opts.include_runtime {
        effects::effects_js(doc)
    } else {
        String::new()
    };

    let mut html = String::with_capacity(markup.len() + 1024);
    push_head_meta(&mut html, doc);
    html.push_str("<link rel=\"stylesheet\" href=\"css/slideflow.css\">\n");
    html.push_str("<link rel=\"stylesheet\" href=\"css/style.css\">\n");
    html.push_str("</head>\n<body>\n");
    html.push_str(&markup);
    let tools = opts.include_runtime && doc.show.tools && !TOOLS_JS.is_empty();
    if opts.include_runtime {
        if tools {
            // 도구는 런타임보다 먼저: 덱이 만들어질 때 붙는다
            html.push_str("<script src=\"js/tools.js\"></script>\n");
        }
        html.push_str("<script src=\"js/slideflow.js\"></script>\n");
        if !fx_js.is_empty() {
            html.push_str("<script src=\"js/effects.js\"></script>\n");
        }
    }
    let user_js = !doc.script.trim().is_empty();
    if user_js {
        html.push_str("<script src=\"js/app.js\"></script>\n");
    }
    html.push_str("</body>\n</html>\n");

    let mut style = String::from("/* SlideFlow: 글꼴과 테마 */\n");
    style.push_str(&deck_css(doc, &resolver, &opts.system_fonts));
    if !tokens.is_empty() {
        style.push_str("\n/* 디자인 토큰 */\n:root{");
        style.push_str(&tokens);
        style.push_str("}\n");
    }
    style.push_str("\n/* 슬라이드와 개체 (위치·크기·서식) */\n");
    style.push_str(&rules);
    if !states.is_empty() {
        style.push_str("\n/* 상태 (마우스 올림·누름) */\n");
        style.push_str(&states);
        style.push('\n');
    }
    if !media.is_empty() {
        style.push_str("\n/* 반응형 (태블릿·모바일) */\n");
        style.push_str(&media);
        style.push('\n');
    }
    if !doc.stylesheet.trim().is_empty() {
        style.push_str("\n/* 문서 스타일시트 */\n");
        style.push_str(doc.stylesheet.trim());
        style.push('\n');
    }

    let mut runtime_css = String::from(RUNTIME_CSS);
    if tools {
        runtime_css.push_str(TOOLS_CSS);
    }
    runtime_css.push_str(&fx_css);
    runtime_css.push('\n');

    let mut files = vec![
        SiteFile {
            path: "index.html".into(),
            bytes: html.into_bytes(),
        },
        SiteFile {
            path: "css/slideflow.css".into(),
            bytes: runtime_css.into_bytes(),
        },
        SiteFile {
            path: "css/style.css".into(),
            bytes: style.into_bytes(),
        },
    ];
    if opts.include_runtime {
        files.push(SiteFile {
            path: "js/slideflow.js".into(),
            bytes: RUNTIME_JS.as_bytes().to_vec(),
        });
        if tools {
            files.push(SiteFile {
                path: "js/tools.js".into(),
                bytes: TOOLS_JS.as_bytes().to_vec(),
            });
        }
        if !fx_js.is_empty() {
            files.push(SiteFile {
                path: "js/effects.js".into(),
                bytes: fx_js.into_bytes(),
            });
        }
    }
    if user_js {
        let mut js = String::from("/* 사용자 스크립트 (SlideFlow 개발 탭 > 스크립트) */\n");
        js.push_str(doc.script.trim());
        js.push('\n');
        files.push(SiteFile {
            path: "js/app.js".into(),
            bytes: js.into_bytes(),
        });
    }
    for (name, path) in resolver.used.into_inner() {
        if let Some(bytes) = store.get(&path) {
            files.push(SiteFile {
                path: name,
                bytes: bytes.to_vec(),
            });
        }
    }
    if opts.embed_source {
        // source_json 은 `<` 를 < 로 바꾼 JSON 이라 그대로 읽힌다.
        files.push(SiteFile {
            path: "slideflow.json".into(),
            bytes: source_json(doc).into_bytes(),
        });
    }
    files
}

/// 마크업에서 `<style …>…</style>` 블록 하나를 잘라 안쪽 CSS 를 돌려준다 (없으면 빈 문자열).
fn cut_style_block(markup: &mut String, open: &str) -> String {
    let Some(start) = markup.find(open) else {
        return String::new();
    };
    let Some(len) = markup[start..].find("</style>\n") else {
        return String::new();
    };
    let css = markup[start + open.len()..start + len].trim().to_string();
    markup.replace_range(start..start + len + "</style>\n".len(), "");
    css
}

/// 파일 목록을 zip 으로 쓴다.
pub fn write_zip<W: Write + Seek>(files: &[SiteFile], w: W) -> zip::result::ZipResult<W> {
    use zip::write::SimpleFileOptions;
    let mut zw = zip::ZipWriter::new(w);
    let opts = SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for f in files {
        zw.start_file(f.path.as_str(), opts)?;
        zw.write_all(&f.bytes)?;
    }
    zw.finish()
}

/// 슬라이드(`<section class="sf-slide" …>`)와 개체(`<div class="sf-el …" …>`) 여는 태그의
/// `style="…"` 를 빼서 CSS 규칙으로 옮긴다. 그 밖의 태그(본문 단락, SVG 등)의 style 은 남긴다.
fn extract_styles(markup: &str) -> (String, String) {
    let mut out = String::with_capacity(markup.len());
    let mut css = String::new();
    let mut rest = markup;
    loop {
        let next = [
            ("<section class=\"sf-slide\"", "data-slide-id", ".sf-slide"),
            ("<div class=\"sf-el ", "data-el-id", ".sf-el"),
        ]
        .iter()
        .filter_map(|&(pat, attr, sel)| rest.find(pat).map(|i| (i, attr, sel)))
        .min_by_key(|t| t.0);
        let Some((start, attr, sel)) = next else {
            out.push_str(rest);
            break;
        };
        out.push_str(&rest[..start]);
        rest = &rest[start..];
        // 속성 값은 esc_attr 로 `>` 가 이스케이프되어 있으므로 첫 `>` 가 태그 끝.
        let Some(end) = rest.find('>') else {
            out.push_str(rest);
            break;
        };
        let tag = &rest[..end];
        match (attr_value(tag, attr), find_attr(tag, "style")) {
            (Some(id), Some((s, e, value))) => {
                out.push_str(&tag[..s]);
                out.push_str(&tag[e..]);
                let decls = unescape_attr(value);
                let _ = writeln!(css, "{sel}[{attr}=\"{}\"]{{{}}}", css_string(&unescape_attr(id)), decls.trim());
            }
            _ => out.push_str(tag),
        }
        rest = &rest[end..];
    }
    (out, css)
}

/// ` name="value"` 의 (공백 포함 시작, 끝, value) 위치.
fn find_attr<'a>(tag: &'a str, name: &str) -> Option<(usize, usize, &'a str)> {
    let pat = format!(" {name}=\"");
    let s = tag.find(&pat)?;
    let v0 = s + pat.len();
    let len = tag[v0..].find('"')?;
    Some((s, v0 + len + 1, &tag[v0..v0 + len]))
}

fn attr_value<'a>(tag: &'a str, name: &str) -> Option<&'a str> {
    find_attr(tag, name).map(|t| t.2)
}

fn unescape_attr(s: &str) -> String {
    s.replace("&quot;", "\"")
        .replace("&#39;", "'")
        .replace("&lt;", "<")
        .replace("&gt;", ">")
        .replace("&amp;", "&")
}

/// CSS 문자열 안에 넣을 값: `\` 와 `"` 를 이스케이프하고 줄바꿈은 뺀다.
fn css_string(s: &str) -> String {
    s.chars()
        .filter(|c| !c.is_control())
        .flat_map(|c| match c {
            '"' | '\\' => vec!['\\', c],
            _ => vec![c],
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn moves_slide_and_element_styles() {
        let m = "<section class=\"sf-slide\" data-slide-id=\"s1\" data-transition=\"fade\" style=\"background:#fff;\">\n\
                 <div class=\"sf-el sf-text\" data-el-id=\"e1\" style=\"left:1px;font-family:&quot;A B&quot;;\"><p style=\"text-align:left\">x</p></div>\n</section>";
        let (html, css) = extract_styles(m);
        assert!(!html.contains("background"));
        assert!(!html.contains("left:1px"));
        assert!(html.contains("<p style=\"text-align:left\">"), "inner styles stay: {html}");
        assert!(css.contains(".sf-slide[data-slide-id=\"s1\"]{background:#fff;}"));
        assert!(css.contains(".sf-el[data-el-id=\"e1\"]{left:1px;font-family:\"A B\";}"));
    }

    #[test]
    fn asset_names_are_safe() {
        let a = Asset {
            id: "../evil".into(),
            kind: crate::model::AssetKind::Image,
            path: "assets/x.PNG".into(),
            mime: "image/png".into(),
            hash: String::new(),
            width: None,
            height: None,
        };
        assert_eq!(asset_file_name(&a), "assets/evil.png");
    }
}

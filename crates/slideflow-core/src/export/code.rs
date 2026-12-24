//! 코드 블록 요소: 사용자 HTML·CSS·JS 를 iframe 문서 하나로 묶는다.
//!
//! - 내보낸 HTML: 요소 안 `.sf-code-box[data-sf-code]` 에 문서 전체를 담아 두고, 런타임이 슬라이드가
//!   보일 때 `<iframe sandbox="allow-scripts" srcdoc>` 을 만들고 떠나면 없앤다 (다시 오면 처음부터).
//! - 앱(쇼·미리 보기): 웹뷰 CSP 가 srcdoc 스크립트를 막으므로 `sf-code` 커스텀 프로토콜이
//!   [`code_document`] 를 그대로 내준다 (src-tauri `serve_code`).
//! - sandbox 에 allow-same-origin 을 주지 않아 코드는 불투명 출처에서 돈다: 덱·앱 IPC 에 손댈 수 없다.
//! - 라이브러리는 jsDelivr 에서 버전을 고정하고 SRI(integrity)로 검사해 불러온다. 인터넷이 필요하다.

use std::fmt::Write as _;

use super::html::{esc_attr, esc_text};
use crate::objects::CodeContent;

const CDN: &str = "https://cdn.jsdelivr.net/npm/";

/// 라이브러리 파일 (패키지 안 경로 + SRI 해시).
pub struct LibFile {
    pub path: &'static str,
    pub integrity: &'static str,
}

/// 코드 블록에서 고를 수 있는 라이브러리.
pub struct Library {
    pub id: &'static str,
    pub label: &'static str,
    /// npm 패키지 이름
    pub package: &'static str,
    pub version: &'static str,
    pub license: &'static str,
    /// 일반 `<script>` 로 넣는 파일 (전역 변수를 만든다)
    pub scripts: &'static [LibFile],
    /// import map 항목: (지정자, 패키지 안 경로). 경로가 `/` 로 끝나면 접두사 매핑.
    pub imports: &'static [(&'static str, &'static str)],
    /// import map 으로 불러오는 모듈 파일의 무결성
    pub modules: &'static [LibFile],
    /// 코드에서 쓰는 이름 (안내용)
    pub usage: &'static str,
}

impl Library {
    fn url(&self, path: &str) -> String {
        format!("{CDN}{}@{}/{}", self.package, self.version, path)
    }
}

/// 고를 수 있는 라이브러리 목록. 버전·해시는 npm 배포 파일에서 계산했다 (jsDelivr 는 같은 바이트를 준다).
pub const LIBRARIES: &[Library] = &[
    Library {
        id: "three",
        label: "three.js",
        package: "three",
        version: "0.187.0",
        license: "MIT",
        scripts: &[],
        imports: &[("three", "build/three.module.js"), ("three/addons/", "examples/jsm/")],
        modules: &[
            LibFile {
                path: "build/three.module.js",
                integrity: "sha384-T/E3B9AvPtLn5PKD7aTSFqizQcA4kHDfU0lub7u0fvM4w9BMGcSb3yI7r5LqMAMn",
            },
            LibFile {
                path: "build/three.core.js",
                integrity: "sha384-drH6BueSlcvoXCwAqWkNJvXwu2Ax3mnGOmZnIXaomedIw+uXSP9Bf/XIUINgLUW+",
            },
        ],
        usage: "import * as THREE from \"three\"",
    },
    Library {
        id: "gsap",
        label: "GSAP",
        package: "gsap",
        version: "3.15.1",
        license: "GSAP Standard License (무료)",
        scripts: &[LibFile {
            path: "dist/gsap.min.js",
            integrity: "sha384-3vCAhD+a3BOliP3QqjQINn6ZWiZxoqu0WFxX5ZQZgqekDZuSb1mJBrrLMmu94H8f",
        }],
        imports: &[],
        modules: &[],
        usage: "gsap",
    },
    Library {
        id: "anime",
        label: "anime.js",
        package: "animejs",
        version: "5.0.1",
        license: "MIT",
        scripts: &[],
        imports: &[("animejs", "dist/bundles/anime.esm.min.js")],
        modules: &[LibFile {
            path: "dist/bundles/anime.esm.min.js",
            integrity: "sha384-aKQS3A/Pm4chl5ZjwkXIM03LPPp6UYUN0u9GWgnA3Y+CiOgZxE8eFwzSVmiF2Y7X",
        }],
        usage: "import { animate } from \"animejs\"",
    },
    Library {
        id: "p5",
        label: "p5.js",
        package: "p5",
        version: "2.4.0",
        license: "LGPL-2.1",
        scripts: &[LibFile {
            path: "lib/p5.min.js",
            integrity: "sha384-rcP1CPdkMPs3RfZNrF0DgxdaFM1t5rcIw5CmGbe+Y/2EVHpXRuKoaRqnjQfkg8/a",
        }],
        imports: &[],
        modules: &[],
        usage: "new p5((p) => { … })",
    },
    Library {
        id: "matter",
        label: "Matter.js (물리)",
        package: "matter-js",
        version: "0.20.0",
        license: "MIT",
        scripts: &[LibFile {
            path: "build/matter.min.js",
            integrity: "sha384-ZRKYEXtLBVeqs9z1WxyeKutCqnkqolS/r1EUWuoUpG4ZKbnRAIXnHhHdnNuiB6CL",
        }],
        imports: &[],
        modules: &[],
        usage: "Matter",
    },
    Library {
        id: "lottie",
        label: "Lottie",
        package: "lottie-web",
        version: "5.13.0",
        license: "MIT",
        scripts: &[LibFile {
            path: "build/player/lottie.min.js",
            integrity: "sha384-vfy4Ln1gWZnGF5PKMEkqQ+kS3n2GAauccVbfcEDS59jQl6EbNsVVCHzSP0OtTpRC",
        }],
        imports: &[],
        modules: &[],
        usage: "lottie.loadAnimation({ … })",
    },
    Library {
        id: "d3",
        label: "D3",
        package: "d3",
        version: "7.9.2",
        license: "ISC",
        scripts: &[LibFile {
            path: "dist/d3.min.js",
            integrity: "sha384-LxfWGZyh6PaLjBRPf7NWiEYs9Mn0UQ6ZmqbLLZhxlOBBNWF2a2K0Pfc5efkrNnhQ",
        }],
        imports: &[],
        modules: &[],
        usage: "d3",
    },
    Library {
        id: "chartjs",
        label: "Chart.js",
        package: "chart.js",
        version: "4.6.3",
        license: "MIT",
        scripts: &[LibFile {
            path: "dist/chart.umd.min.js",
            integrity: "sha384-15+MaZPOQzB6LgzespevqKOM2SRE6r5627BhWsFOtm0OQQS0adbw35Gsmt3mxPVE",
        }],
        imports: &[],
        modules: &[],
        usage: "new Chart(canvas, { … })",
    },
];

pub fn library(id: &str) -> Option<&'static Library> {
    LIBRARIES.iter().find(|l| l.id == id)
}

/// iframe 안에서 슬라이드 넘김 키를 덱으로 넘긴다. 코드가 `preventDefault()` 하면 넘기지 않는다.
const BOOTSTRAP: &str = "(function(){var K={ArrowRight:1,ArrowLeft:1,ArrowUp:1,ArrowDown:1,PageUp:1,PageDown:1,Home:1,End:1,Escape:1};\
addEventListener('keydown',function(e){if(!K[e.key]||e.altKey||e.ctrlKey||e.metaKey)return;var t=e.target;\
if(t&&(t.isContentEditable||/^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName)))return;\
setTimeout(function(){if(!e.defaultPrevented)parent.postMessage({sfCodeKey:e.key},'*');});});})();";

/// `</script`·`</style` 가 태그를 닫지 않게 (대소문자 무시).
fn guard_end_tag(src: &str, tag: &str) -> String {
    let needle = format!("</{tag}");
    let lower = src.to_ascii_lowercase();
    if !lower.contains(&needle) {
        return src.to_string();
    }
    let mut out = String::with_capacity(src.len() + 8);
    let mut i = 0;
    while let Some(pos) = lower[i..].find(&needle) {
        let at = i + pos;
        out.push_str(&src[i..at]);
        out.push_str("<\\/");
        out.push_str(&src[at + 2..at + needle.len()]);
        i = at + needle.len();
    }
    out.push_str(&src[i..]);
    out
}

/// JSON 문자열 리터럴 (import map 용).
fn json_str(s: &str) -> String {
    serde_json::to_string(s).unwrap_or_else(|_| "\"\"".into())
}

/// iframe 에 넣을 완전한 HTML 문서.
pub fn code_document(c: &CodeContent) -> String {
    let libs: Vec<&Library> = c.libraries.iter().filter_map(|id| library(id)).collect();
    let mut out = String::with_capacity(c.html.len() + c.css.len() + c.js.len() + 1024);
    out.push_str("<!DOCTYPE html>\n<html><head><meta charset=\"utf-8\">\n");
    out.push_str("<meta name=\"viewport\" content=\"width=device-width,initial-scale=1\">\n");
    out.push_str("<style>html,body{margin:0;width:100%;height:100%;overflow:hidden;background:transparent}</style>\n");

    let imports: Vec<(&str, String)> = libs
        .iter()
        .flat_map(|l| l.imports.iter().map(move |(k, p)| (*k, l.url(p))))
        .collect();
    if !imports.is_empty() {
        out.push_str("<script type=\"importmap\">{\"imports\":{");
        for (i, (k, url)) in imports.iter().enumerate() {
            if i > 0 {
                out.push(',');
            }
            let _ = write!(out, "{}:{}", json_str(k), json_str(url));
        }
        out.push_str("},\"integrity\":{");
        let mut first = true;
        for l in &libs {
            for f in l.modules {
                if !first {
                    out.push(',');
                }
                first = false;
                let _ = write!(out, "{}:{}", json_str(&l.url(f.path)), json_str(f.integrity));
            }
        }
        out.push_str("}}</script>\n");
    }
    for l in &libs {
        for f in l.scripts {
            let _ = writeln!(
                out,
                "<script src=\"{}\" integrity=\"{}\" crossorigin=\"anonymous\"></script>",
                esc_attr(&l.url(f.path)),
                esc_attr(f.integrity)
            );
        }
    }
    let _ = writeln!(out, "<script>{BOOTSTRAP}</script>");
    if !c.css.trim().is_empty() {
        let _ = writeln!(out, "<style>\n{}\n</style>", guard_end_tag(&c.css, "style"));
    }
    out.push_str("</head><body>\n");
    out.push_str(&c.html);
    out.push('\n');
    if !c.js.trim().is_empty() {
        let _ = writeln!(out, "<script type=\"module\">\n{}\n</script>", guard_end_tag(&c.js, "script"));
    }
    out.push_str("</body></html>\n");
    out
}

/// 요소 안 마크업: 자리 표시 + 실행할 문서. 런타임이 슬라이드가 보일 때 iframe 을 얹는다.
pub(crate) fn render_code(out: &mut String, c: &CodeContent) {
    let _ = write!(
        out,
        "<div class=\"sf-code-box\" data-interactive=\"{}\" data-sf-code=\"{}\"><div class=\"sf-code-poster\"><span class=\"sf-code-name\">{}</span>",
        c.interactive,
        esc_attr(&code_document(c)),
        esc_text(if c.name.trim().is_empty() { "코드 블록" } else { c.name.trim() })
    );
    let labels: Vec<&str> = c.libraries.iter().filter_map(|id| library(id)).map(|l| l.label).collect();
    if !labels.is_empty() {
        let _ = write!(out, "<span class=\"sf-code-libs\">{}</span>", esc_text(&labels.join(" · ")));
    }
    out.push_str("</div></div>");
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn end_tags_cannot_escape() {
        assert_eq!(guard_end_tag("a</script>b</SCRIPT >", "script"), "a<\\/script>b<\\/SCRIPT >");
        assert_eq!(guard_end_tag("p{}</style>", "style"), "p{}<\\/style>");
        assert_eq!(guard_end_tag("plain", "script"), "plain");
    }

    #[test]
    fn document_has_import_map_and_scripts() {
        let c = CodeContent {
            html: "<canvas id=\"c\"></canvas>".into(),
            css: "body{background:#000}".into(),
            js: "import * as THREE from \"three\"; console.log('</script>')".into(),
            libraries: vec!["three".into(), "gsap".into()],
            ..CodeContent::default()
        };
        let d = code_document(&c);
        assert!(d.contains(
            "<script type=\"importmap\">{\"imports\":{\"three\":\"https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.module.js\""
        ));
        assert!(d.contains("\"three/addons/\":\"https://cdn.jsdelivr.net/npm/three@0.187.0/examples/jsm/\""));
        assert!(d.contains("\"https://cdn.jsdelivr.net/npm/three@0.187.0/build/three.core.js\":\"sha384-"));
        assert!(d.contains("<script src=\"https://cdn.jsdelivr.net/npm/gsap@3.15.1/dist/gsap.min.js\" integrity=\"sha384-"));
        assert!(d.contains("<script type=\"module\">"));
        assert!(d.contains("console.log('<\\/script>')"));
        assert_eq!(d.matches("</script>").count(), 4, "importmap, gsap, bootstrap, module");
        // 고른 라이브러리가 없으면 import map 도 없다
        let plain = code_document(&CodeContent::default());
        assert!(!plain.contains("importmap"));
        assert!(!plain.contains("type=\"module\""));
    }

    #[test]
    fn markup_escapes_document_into_attribute() {
        let c = CodeContent {
            html: "<b>\"hi\"</b>".into(),
            name: "<회전>".into(),
            libraries: vec!["three".into()],
            ..CodeContent::default()
        };
        let mut out = String::new();
        render_code(&mut out, &c);
        assert!(out.starts_with("<div class=\"sf-code-box\" data-interactive=\"true\" data-sf-code=\"&lt;!DOCTYPE html&gt;"));
        assert!(out.contains("&lt;b&gt;&quot;hi&quot;&lt;/b&gt;"));
        assert!(out.contains("<span class=\"sf-code-name\">&lt;회전&gt;</span>"));
        assert!(out.contains("<span class=\"sf-code-libs\">three.js</span>"));
    }

    #[test]
    fn validate_rejects_unknown_and_duplicate_libraries() {
        let mut c = CodeContent::default();
        assert!(c.validate().is_ok());
        c.libraries = vec!["nope".into()];
        assert!(c.validate().is_err());
        c.libraries = vec!["three".into(), "three".into()];
        assert!(c.validate().is_err());
        c.libraries = vec![];
        c.js = "x".repeat(crate::objects::MAX_CODE_BYTES + 1);
        assert!(c.validate().is_err());
    }
}

//! PowerPoint(`.pptx`) 가져오기.
//!
//! 슬라이드 순서·크기, 텍스트(문단·글머리 기호·글꼴 서식), 도형(채우기·윤곽선),
//! 그림(자르기 포함), 표, 그룹(풀어서), 배경, 슬라이드 노트, 숨긴 슬라이드를 옮긴다.
//! 개체 틀의 위치·서식은 슬라이드 → 레이아웃 → 마스터 순서로 물려받는다.
//! 마스터·레이아웃에 놓인 장식 도형은 슬라이드마다 잠긴 개체로 복사한다.
//! 차트·SmartArt·동영상·애니메이션·전환은 가져오지 않는다.

use std::collections::HashMap;
use std::io::{Cursor, Read};

use crate::assets::{MemoryAssets, register_asset};
use crate::model::{
    AssetKind, AutoFit, Background, Border, BorderStyle, Content, Element, Fill, FontRef, Frame, GradientShape, GradientStop, ImageCrop,
    ImageFit, Insets, ListKind, Paragraph, Presentation, Run, Script, ShapeKind, Size, Slide, Style, TextAlign, TextContent, VerticalAlign,
};
use crate::objects::{TableCell, TableContent};
use crate::{Error, Result};

/// 압축 해제 크기 한도 (한 파일·전체). 압축 폭탄 방어.
const MAX_PART: u64 = 200 * 1024 * 1024;
const MAX_TOTAL: u64 = 1024 * 1024 * 1024;
/// 슬라이드 수 한도.
const MAX_SLIDES: usize = 2000;
/// EMU (1pt = 12700 EMU).
const EMU_PER_PT: f32 = 12700.0;

/// `.pptx` 바이트에서 문서와 에셋을 만든다.
pub fn import(bytes: &[u8]) -> Result<(Presentation, MemoryAssets)> {
    let mut pkg = Package::open(bytes)?;
    let pres_xml = pkg
        .text("ppt/presentation.xml")?
        .ok_or_else(|| Error::Invalid("PowerPoint 파일이 아님 (ppt/presentation.xml 없음)".into()))?;
    let pres = parse_xml(&pres_xml)?;
    let pres_rels = pkg.rels("ppt/presentation.xml")?;

    let (cx, cy) = pres
        .find("sldSz")
        .map(|s| (s.num("cx").unwrap_or(12_192_000.0), s.num("cy").unwrap_or(6_858_000.0)))
        .unwrap_or((12_192_000.0, 6_858_000.0));
    let cx = if cx > 0.0 { cx } else { 12_192_000.0 };
    let width = 1920u32;
    let height = ((cy / cx) * width as f32).round().clamp(100.0, 20_000.0) as u32;
    let scale = width as f32 / cx;
    let pt = width as f32 / (cx / EMU_PER_PT);

    let mut theme = ThemeInfo::default();
    if let Some(rel) = pres_rels.values().find(|r| r.kind.ends_with("/theme"))
        && let Some(xml) = pkg.text(&rel.target)?
    {
        theme = ThemeInfo::parse(&parse_xml(&xml)?);
    }

    let title = match pkg.text("docProps/core.xml")? {
        Some(x) => parse_xml(&x)?.find("title").map(|t| t.text.trim().to_string()).unwrap_or_default(),
        None => String::new(),
    };
    let mut doc = Presentation::new(if title.is_empty() {
        "가져온 프레젠테이션".to_string()
    } else {
        title
    });
    doc.slides.clear();
    doc.meta.size = Size { width, height };
    theme.apply(&mut doc);

    let mut ctx = Ctx {
        doc,
        assets: MemoryAssets::default(),
        theme,
        scale,
        pt,
        media: HashMap::new(),
        parts: HashMap::new(),
    };

    let order: Vec<String> = pres
        .find("sldIdLst")
        .map(|l| l.children("sldId").filter_map(|s| s.attr("r:id")).map(str::to_string).collect())
        .unwrap_or_default();
    for rid in order.iter().take(MAX_SLIDES) {
        let Some(rel) = pres_rels.get(rid) else { continue };
        let path = rel.target.clone();
        if let Some(slide) = ctx.slide(&mut pkg, &path)? {
            ctx.doc.slides.push(slide);
        }
    }
    if ctx.doc.slides.is_empty() {
        let id = ctx.doc.next_id("s");
        ctx.doc.slides.push(Slide::new(id));
    }
    Ok((ctx.doc, ctx.assets))
}

// ───────────────────────── 패키지(ZIP) ─────────────────────────

struct Package<'a> {
    zip: zip::ZipArchive<Cursor<&'a [u8]>>,
    total: u64,
}

#[derive(Clone)]
struct Rel {
    kind: String,
    /// 패키지 안 경로 (외부 링크면 그대로의 주소)
    target: String,
    external: bool,
}

impl<'a> Package<'a> {
    fn open(bytes: &'a [u8]) -> Result<Self> {
        let zip = zip::ZipArchive::new(Cursor::new(bytes)).map_err(|_| Error::Invalid("PowerPoint 파일이 아님 (ZIP 아님)".into()))?;
        Ok(Self { zip, total: 0 })
    }

    fn bytes(&mut self, path: &str) -> Result<Option<Vec<u8>>> {
        let mut f = match self.zip.by_name(path) {
            Ok(f) => f,
            Err(zip::result::ZipError::FileNotFound) => return Ok(None),
            Err(e) => return Err(e.into()),
        };
        if f.size() > MAX_PART || self.total + f.size() > MAX_TOTAL {
            return Err(Error::Invalid(format!("파일이 너무 큼: {path}")));
        }
        let mut out = Vec::with_capacity(f.size() as usize);
        (&mut f)
            .take(MAX_PART + 1)
            .read_to_end(&mut out)
            .map_err(|e| Error::Invalid(format!("읽기 실패: {path}: {e}")))?;
        if out.len() as u64 > MAX_PART {
            return Err(Error::Invalid(format!("파일이 너무 큼: {path}")));
        }
        self.total += out.len() as u64;
        Ok(Some(out))
    }

    fn text(&mut self, path: &str) -> Result<Option<String>> {
        Ok(self.bytes(path)?.map(|b| {
            let b = b.strip_prefix(&[0xEF, 0xBB, 0xBF][..]).unwrap_or(&b).to_vec();
            String::from_utf8_lossy(&b).into_owned()
        }))
    }

    /// `part` 의 관계 목록 (`_rels/*.rels`).
    fn rels(&mut self, part: &str) -> Result<HashMap<String, Rel>> {
        let (dir, name) = part.rsplit_once('/').unwrap_or(("", part));
        let path = if dir.is_empty() {
            format!("_rels/{name}.rels")
        } else {
            format!("{dir}/_rels/{name}.rels")
        };
        let mut out = HashMap::new();
        let Some(xml) = self.text(&path)? else { return Ok(out) };
        for r in parse_xml(&xml)?.children("Relationship") {
            let (Some(id), Some(target)) = (r.attr("Id"), r.attr("Target")) else {
                continue;
            };
            let external = r.attr("TargetMode") == Some("External");
            let target = if external { target.to_string() } else { resolve(dir, target) };
            out.insert(
                id.to_string(),
                Rel {
                    kind: r.attr("Type").unwrap_or_default().to_string(),
                    target,
                    external,
                },
            );
        }
        Ok(out)
    }
}

/// 관계 대상 경로를 패키지 경로로 바꾼다 (`../media/a.png` 등).
fn resolve(dir: &str, target: &str) -> String {
    let mut parts: Vec<&str> = if target.starts_with('/') {
        vec![]
    } else {
        dir.split('/').filter(|s| !s.is_empty()).collect()
    };
    for seg in target.split('/') {
        match seg {
            "" | "." => {}
            ".." => {
                parts.pop();
            }
            s => parts.push(s),
        }
    }
    parts.join("/")
}

// ───────────────────────── 아주 작은 XML 읽기 ─────────────────────────

#[derive(Debug, Default)]
struct Node {
    name: String,
    attrs: Vec<(String, String)>,
    children: Vec<Node>,
    /// 바로 아래 글자 (자식 요소 글자는 포함하지 않음)
    text: String,
}

fn local(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, l)| l)
}

impl Node {
    fn is(&self, local_name: &str) -> bool {
        local(&self.name) == local_name
    }

    /// 속성. `r:id` 처럼 접두어가 붙은 이름은 접두어가 달라도 이름이 같으면 찾는다.
    fn attr(&self, name: &str) -> Option<&str> {
        if let Some(v) = self.attrs.iter().find(|(k, _)| k == name) {
            return Some(&v.1);
        }
        let (_, l) = name.split_once(':')?;
        self.attrs
            .iter()
            .find(|(k, _)| k.contains(':') && local(k) == l)
            .map(|(_, v)| v.as_str())
    }

    fn num(&self, name: &str) -> Option<f32> {
        self.attr(name).and_then(|v| v.trim().parse::<f64>().ok()).map(|v| v as f32)
    }

    fn flag(&self, name: &str) -> Option<bool> {
        self.attr(name).map(|v| matches!(v, "1" | "true" | "on"))
    }

    fn child(&self, local_name: &str) -> Option<&Node> {
        self.children.iter().find(|c| c.is(local_name))
    }

    fn children<'s>(&'s self, local_name: &'s str) -> impl Iterator<Item = &'s Node> + 's {
        self.children.iter().filter(move |c| c.is(local_name))
    }

    fn path(&self, names: &[&str]) -> Option<&Node> {
        names.iter().try_fold(self, |n, name| n.child(name))
    }

    /// 깊이 우선으로 처음 찾은 요소.
    fn find(&self, local_name: &str) -> Option<&Node> {
        if self.is(local_name) {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.find(local_name))
    }

    /// 모든 하위 글자 (`a:t` 등).
    fn all_text(&self) -> String {
        let mut s = self.text.clone();
        for c in &self.children {
            s.push_str(&c.all_text());
        }
        s
    }
}

fn parse_xml(src: &str) -> Result<Node> {
    let mut stack: Vec<Node> = vec![Node::default()];
    let b = src.as_bytes();
    let mut i = 0;
    let bad = || Error::Invalid("XML 형식 오류".into());
    while i < b.len() {
        if b[i] != b'<' {
            let end = src[i..].find('<').map_or(b.len(), |n| i + n);
            let top = stack.last_mut().ok_or_else(bad)?;
            top.text.push_str(&unescape(&src[i..end]));
            i = end;
            continue;
        }
        let rest = &src[i..];
        if rest.starts_with("<?") {
            i += rest.find("?>").ok_or_else(bad)? + 2;
        } else if rest.starts_with("<!--") {
            i += rest.find("-->").ok_or_else(bad)? + 3;
        } else if rest.starts_with("<![CDATA[") {
            let end = rest.find("]]>").ok_or_else(bad)?;
            stack.last_mut().ok_or_else(bad)?.text.push_str(&rest[9..end]);
            i += end + 3;
        } else if rest.starts_with("<!") {
            i += rest.find('>').ok_or_else(bad)? + 1;
        } else if rest.starts_with("</") {
            i += rest.find('>').ok_or_else(bad)? + 1;
            if stack.len() < 2 {
                return Err(bad());
            }
            let done = stack.pop().ok_or_else(bad)?;
            stack.last_mut().ok_or_else(bad)?.children.push(done);
        } else {
            let end = tag_end(rest).ok_or_else(bad)?;
            let inner = &rest[1..end];
            let self_close = inner.ends_with('/');
            let inner = inner.trim_end_matches('/');
            let (name, attrs) = parse_tag(inner);
            let node = Node {
                name,
                attrs,
                ..Default::default()
            };
            if self_close {
                stack.last_mut().ok_or_else(bad)?.children.push(node);
            } else {
                if stack.len() > 256 {
                    return Err(Error::Invalid("XML 이 너무 깊음".into()));
                }
                stack.push(node);
            }
            i += end + 1;
        }
    }
    while stack.len() > 1 {
        let done = stack.pop().ok_or_else(bad)?;
        stack.last_mut().ok_or_else(bad)?.children.push(done);
    }
    let mut root = stack.pop().ok_or_else(bad)?;
    root.children.retain(|c| !c.name.is_empty());
    match root.children.len() {
        0 => Err(bad()),
        _ => Ok(root.children.swap_remove(0)),
    }
}

/// 따옴표 안의 `>` 를 건너뛰고 태그 끝 위치.
fn tag_end(s: &str) -> Option<usize> {
    let mut quote: Option<u8> = None;
    for (i, c) in s.bytes().enumerate() {
        match (quote, c) {
            (Some(q), c) if c == q => quote = None,
            (Some(_), _) => {}
            (None, b'"' | b'\'') => quote = Some(c),
            (None, b'>') => return Some(i),
            _ => {}
        }
    }
    None
}

fn parse_tag(s: &str) -> (String, Vec<(String, String)>) {
    let s = s.trim();
    let name_end = s.find(|c: char| c.is_whitespace()).unwrap_or(s.len());
    let name = s[..name_end].to_string();
    let mut attrs = vec![];
    let mut rest = &s[name_end..];
    loop {
        rest = rest.trim_start();
        let Some(eq) = rest.find('=') else { break };
        let key = rest[..eq].trim().to_string();
        let after = rest[eq + 1..].trim_start();
        let Some(q) = after.chars().next().filter(|c| *c == '"' || *c == '\'') else {
            break;
        };
        let Some(close) = after[1..].find(q) else { break };
        attrs.push((key, unescape(&after[1..1 + close])));
        rest = &after[close + 2..];
    }
    (name, attrs)
}

fn unescape(s: &str) -> String {
    if !s.contains('&') {
        return s.to_string();
    }
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    while let Some(at) = rest.find('&') {
        out.push_str(&rest[..at]);
        let tail = &rest[at..];
        let Some(semi) = tail.find(';').filter(|n| *n <= 10) else {
            out.push('&');
            rest = &tail[1..];
            continue;
        };
        let ent = &tail[1..semi];
        let ch = match ent {
            "amp" => Some('&'),
            "lt" => Some('<'),
            "gt" => Some('>'),
            "quot" => Some('"'),
            "apos" => Some('\''),
            _ if ent.starts_with("#x") || ent.starts_with("#X") => u32::from_str_radix(&ent[2..], 16).ok().and_then(char::from_u32),
            _ if ent.starts_with('#') => ent[1..].parse().ok().and_then(char::from_u32),
            _ => None,
        };
        match ch {
            Some(c) => out.push(c),
            None => out.push_str(&tail[..=semi]),
        }
        rest = &tail[semi + 1..];
    }
    out.push_str(rest);
    out
}

// ───────────────────────── 테마 ─────────────────────────

#[derive(Default)]
struct ThemeInfo {
    /// dk1, lt1, dk2, lt2, accent1..6, hlink, folHlink → `#rrggbb`
    colors: HashMap<String, String>,
    major: Option<String>,
    minor: Option<String>,
}

impl ThemeInfo {
    fn parse(root: &Node) -> Self {
        let mut t = ThemeInfo::default();
        if let Some(scheme) = root.find("clrScheme") {
            for c in &scheme.children {
                let val = c
                    .child("srgbClr")
                    .and_then(|n| n.attr("val"))
                    .or_else(|| c.child("sysClr").and_then(|n| n.attr("lastClr")));
                if let Some(hex) = val.and_then(hex6) {
                    t.colors.insert(local(&c.name).to_string(), hex);
                }
            }
        }
        let face = |n: &str| {
            root.find(n)
                .and_then(|f| f.child("latin"))
                .and_then(|l| l.attr("typeface"))
                .filter(|s| !s.is_empty())
                .map(str::to_string)
        };
        t.major = face("majorFont");
        t.minor = face("minorFont");
        t
    }

    fn scheme(&self, name: &str) -> Option<String> {
        let key = match name {
            "tx1" => "dk1",
            "bg1" => "lt1",
            "tx2" => "dk2",
            "bg2" => "lt2",
            n => n,
        };
        self.colors.get(key).cloned().or_else(|| match key {
            "dk1" => Some("#000000".into()),
            "lt1" => Some("#ffffff".into()),
            _ => None,
        })
    }

    fn font(&self, face: &str) -> Option<String> {
        match face {
            "+mj-lt" | "+mj-ea" => self.major.clone(),
            "+mn-lt" | "+mn-ea" => self.minor.clone(),
            f if f.starts_with('+') || f.is_empty() => None,
            f => Some(f.to_string()),
        }
    }

    fn apply(&self, doc: &mut Presentation) {
        let pick = |k: &str| self.colors.get(k).cloned();
        if let (Some(dk), Some(a1), Some(a2), Some(lt)) = (pick("dk1"), pick("accent1"), pick("accent2"), pick("lt1")) {
            doc.theme.colors = vec![dk, a1, a2, lt.clone()];
            doc.theme.background = Background::Solid { color: lt };
        }
        let font = |f: &String| FontRef {
            family: f.clone(),
            css_url: None,
            fallback: vec!["sans-serif".into()],
        };
        if let Some(f) = &self.major {
            doc.theme.fonts.heading = font(f);
        }
        if let Some(f) = &self.minor {
            doc.theme.fonts.body = font(f);
        }
        doc.theme.name = String::new();
    }
}

fn hex6(v: &str) -> Option<String> {
    (v.len() == 6 && v.bytes().all(|b| b.is_ascii_hexdigit())).then(|| format!("#{}", v.to_ascii_lowercase()))
}

fn preset_color(name: &str) -> Option<&'static str> {
    Some(match name {
        "black" => "000000",
        "white" => "ffffff",
        "red" => "ff0000",
        "green" => "008000",
        "blue" => "0000ff",
        "yellow" => "ffff00",
        "gray" | "grey" => "808080",
        "orange" => "ffa500",
        _ => return None,
    })
}

// ───────────────────────── 색 ─────────────────────────

fn rgb_of(hex: &str) -> (f32, f32, f32) {
    let v = u32::from_str_radix(hex.trim_start_matches('#').get(..6).unwrap_or("000000"), 16).unwrap_or(0);
    (
        ((v >> 16) & 255) as f32 / 255.0,
        ((v >> 8) & 255) as f32 / 255.0,
        (v & 255) as f32 / 255.0,
    )
}

fn to_hsl((r, g, b): (f32, f32, f32)) -> (f32, f32, f32) {
    let max = r.max(g).max(b);
    let min = r.min(g).min(b);
    let l = (max + min) / 2.0;
    if (max - min).abs() < 1e-6 {
        return (0.0, 0.0, l);
    }
    let d = max - min;
    let s = if l > 0.5 { d / (2.0 - max - min) } else { d / (max + min) };
    let h = if max == r {
        (g - b) / d + if g < b { 6.0 } else { 0.0 }
    } else if max == g {
        (b - r) / d + 2.0
    } else {
        (r - g) / d + 4.0
    };
    (h / 6.0, s, l)
}

fn from_hsl((h, s, l): (f32, f32, f32)) -> (f32, f32, f32) {
    if s <= 0.0 {
        return (l, l, l);
    }
    let q = if l < 0.5 { l * (1.0 + s) } else { l + s - l * s };
    let p = 2.0 * l - q;
    let f = |mut t: f32| {
        if t < 0.0 {
            t += 1.0;
        }
        if t > 1.0 {
            t -= 1.0;
        }
        if t < 1.0 / 6.0 {
            p + (q - p) * 6.0 * t
        } else if t < 0.5 {
            q
        } else if t < 2.0 / 3.0 {
            p + (q - p) * (2.0 / 3.0 - t) * 6.0
        } else {
            p
        }
    };
    (f(h + 1.0 / 3.0), f(h), f(h - 1.0 / 3.0))
}

fn hex_of((r, g, b): (f32, f32, f32), alpha: f32) -> String {
    let c = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    if alpha < 0.999 {
        format!("#{:02x}{:02x}{:02x}{:02x}", c(r), c(g), c(b), c(alpha))
    } else {
        format!("#{:02x}{:02x}{:02x}", c(r), c(g), c(b))
    }
}

// ───────────────────────── 변환 ─────────────────────────

/// 그룹 좌표 변환 (자식 좌표 → 슬라이드 EMU).
#[derive(Clone, Copy)]
struct Xf {
    ox: f32,
    oy: f32,
    sx: f32,
    sy: f32,
    cx: f32,
    cy: f32,
    rot: f32,
}

impl Xf {
    const ID: Xf = Xf {
        ox: 0.0,
        oy: 0.0,
        sx: 1.0,
        sy: 1.0,
        cx: 0.0,
        cy: 0.0,
        rot: 0.0,
    };

    fn map(&self, x: f32, y: f32, w: f32, h: f32) -> (f32, f32, f32, f32) {
        (
            self.ox + (x - self.cx) * self.sx,
            self.oy + (y - self.cy) * self.sy,
            w * self.sx,
            h * self.sy,
        )
    }
}

/// 개체 틀 서식을 찾는 사슬 (슬라이드 도형 → 레이아웃 → 마스터 → 마스터 글 스타일).
struct Chain<'n> {
    /// 각 단계의 `a:lstStyle` 또는 `p:titleStyle` 등 (lvl1pPr..)
    lists: Vec<&'n Node>,
    /// 각 단계의 `a:bodyPr`
    bodies: Vec<&'n Node>,
    /// 도형 `p:style` 의 글꼴 색
    font_color: Option<String>,
    /// 글머리 기호를 기본으로 쓰는 본문 개체 틀인지
    bullets: bool,
}

impl<'n> Chain<'n> {
    fn lvl(&self, level: u8) -> impl Iterator<Item = &'n Node> + '_ {
        let name = format!("lvl{}pPr", level + 1);
        self.lists.iter().filter_map(move |l| l.child(&name))
    }
}

struct Ctx {
    doc: Presentation,
    assets: MemoryAssets,
    theme: ThemeInfo,
    /// EMU → px
    scale: f32,
    /// pt → px
    pt: f32,
    /// 패키지 경로 → 에셋 id (같은 그림 다시 등록하지 않기)
    media: HashMap<String, Option<String>>,
    /// 레이아웃·마스터 XML 캐시
    parts: HashMap<String, std::rc::Rc<Part>>,
}

struct Part {
    root: Node,
    rels: HashMap<String, Rel>,
    path: String,
}

impl Ctx {
    fn part(&mut self, pkg: &mut Package, path: &str) -> Result<Option<std::rc::Rc<Part>>> {
        if let Some(p) = self.parts.get(path) {
            return Ok(Some(p.clone()));
        }
        let Some(xml) = pkg.text(path)? else { return Ok(None) };
        let part = std::rc::Rc::new(Part {
            root: parse_xml(&xml)?,
            rels: pkg.rels(path)?,
            path: path.to_string(),
        });
        self.parts.insert(path.to_string(), part.clone());
        Ok(Some(part))
    }

    fn px(&self, emu: f32) -> f32 {
        (emu * self.scale * 100.0).round() / 100.0
    }

    fn slide(&mut self, pkg: &mut Package, path: &str) -> Result<Option<Slide>> {
        let Some(sx) = pkg.text(path)? else { return Ok(None) };
        let sld = parse_xml(&sx)?;
        let rels = pkg.rels(path)?;
        let layout = match rels.values().find(|r| r.kind.ends_with("/slideLayout")) {
            Some(r) => self.part(pkg, &r.target.clone())?,
            None => None,
        };
        let master = match layout
            .as_ref()
            .and_then(|l| l.rels.values().find(|r| r.kind.ends_with("/slideMaster")).cloned())
        {
            Some(r) => self.part(pkg, &r.target)?,
            None => None,
        };
        let me = Part {
            root: sld,
            rels,
            path: path.to_string(),
        };

        let id = self.doc.next_id("s");
        let mut slide = Slide::new(id);
        slide.hidden = me.root.attr("show") == Some("0");

        // 배경: 슬라이드 → 레이아웃 → 마스터
        for p in [Some(&me), layout.as_deref(), master.as_deref()].into_iter().flatten() {
            if let Some(bg) = p.root.path(&["cSld", "bg"]) {
                slide.background = self.background(pkg, bg, p)?;
                if slide.background.is_some() {
                    break;
                }
            }
        }

        let levels: Vec<&Part> = [master.as_deref(), layout.as_deref()].into_iter().flatten().collect();
        let show_master =
            me.root.attr("showMasterSp") != Some("0") && layout.as_ref().is_none_or(|l| l.root.attr("showMasterSp") != Some("0"));
        let mut elements = vec![];
        for (i, p) in levels.iter().enumerate() {
            let is_master = master.is_some() && i == 0;
            if is_master && !show_master {
                continue;
            }
            if let Some(tree) = p.root.path(&["cSld", "spTree"]) {
                let mut decor = vec![];
                self.tree(pkg, tree, p, Xf::ID, &layout, &master, true, &mut decor)?;
                for e in &mut decor {
                    e.locked = true;
                }
                elements.extend(decor);
            }
        }
        if let Some(tree) = me.root.path(&["cSld", "spTree"]) {
            self.tree(pkg, tree, &me, Xf::ID, &layout, &master, false, &mut elements)?;
        }
        slide.elements = elements;

        // 노트
        if let Some(r) = me.rels.values().find(|r| r.kind.ends_with("/notesSlide")).cloned()
            && let Some(x) = pkg.text(&r.target)?
        {
            let notes = parse_xml(&x)?;
            if let Some(tree) = notes.path(&["cSld", "spTree"]) {
                let body = tree.children("sp").find(|sp| ph_of(sp).is_some_and(|(t, _)| t == "body"));
                if let Some(tx) = body.and_then(|sp| sp.child("txBody")) {
                    slide.notes = tx
                        .children("p")
                        .map(|p| p.all_text())
                        .collect::<Vec<_>>()
                        .join("\n")
                        .trim()
                        .to_string();
                }
            }
        }
        Ok(Some(slide))
    }

    fn background(&mut self, pkg: &mut Package, bg: &Node, part: &Part) -> Result<Option<Background>> {
        if let Some(pr) = bg.child("bgPr") {
            return Ok(match self.fill(pkg, pr, part, None)? {
                Some(Fill::Solid { color }) => Some(Background::Solid { color }),
                Some(Fill::LinearGradient { angle, stops, shape }) => Some(Background::LinearGradient { angle, stops, shape }),
                Some(Fill::Image { asset_id, .. }) => Some(Background::Image { asset_id }),
                _ => None,
            });
        }
        if let Some(r) = bg.child("bgRef") {
            return Ok(self.color(r).map(|color| Background::Solid { color }));
        }
        Ok(None)
    }

    /// 색 요소를 담은 노드(`a:solidFill`, `a:fontRef` 등)에서 색.
    fn color(&self, holder: &Node) -> Option<String> {
        let c = holder.children.iter().find(|c| {
            matches!(
                local(&c.name),
                "srgbClr" | "schemeClr" | "sysClr" | "prstClr" | "scrgbClr" | "hslClr"
            )
        })?;
        let base = match local(&c.name) {
            "srgbClr" => c.attr("val").and_then(hex6),
            "schemeClr" => c.attr("val").and_then(|v| self.theme.scheme(v)),
            "sysClr" => c
                .attr("lastClr")
                .and_then(hex6)
                .or_else(|| Some(if c.attr("val") == Some("window") { "#ffffff" } else { "#000000" }.into())),
            "prstClr" => c.attr("val").and_then(preset_color).and_then(hex6),
            "scrgbClr" => {
                let f = |k: &str| c.num(k).unwrap_or(0.0) / 100_000.0;
                Some(hex_of((f("r"), f("g"), f("b")), 1.0))
            }
            _ => None,
        }?;
        let mut rgb = rgb_of(&base);
        let mut alpha = 1.0;
        for m in &c.children {
            let v = m.num("val").unwrap_or(100_000.0) / 100_000.0;
            match local(&m.name) {
                "lumMod" | "lumOff" => {
                    let (h, s, mut l) = to_hsl(rgb);
                    if m.is("lumMod") {
                        l *= v;
                    } else {
                        l += v;
                    }
                    rgb = from_hsl((h, s, l.clamp(0.0, 1.0)));
                }
                "shade" => rgb = (rgb.0 * v, rgb.1 * v, rgb.2 * v),
                "tint" => rgb = (1.0 - (1.0 - rgb.0) * v, 1.0 - (1.0 - rgb.1) * v, 1.0 - (1.0 - rgb.2) * v),
                "alpha" => alpha = v.clamp(0.0, 1.0),
                _ => {}
            }
        }
        Some(hex_of(rgb, alpha))
    }

    /// `spPr`·`bgPr`·`tcPr` 같은 속성 노드에서 채우기. 채우기 요소가 없으면 None.
    fn fill(&mut self, pkg: &mut Package, pr: &Node, part: &Part, style_ref: Option<&Node>) -> Result<Option<Fill>> {
        if pr.child("noFill").is_some() {
            return Ok(Some(Fill::None));
        }
        if let Some(s) = pr.child("solidFill") {
            return Ok(Some(self.color(s).map_or(Fill::None, |color| Fill::Solid { color })));
        }
        if let Some(g) = pr.child("gradFill") {
            let mut stops: Vec<GradientStop> = g
                .child("gsLst")
                .map(|l| {
                    l.children("gs")
                        .filter_map(|gs| {
                            Some(GradientStop {
                                color: self.color(gs)?,
                                offset: (gs.num("pos").unwrap_or(0.0) / 100_000.0).clamp(0.0, 1.0),
                            })
                        })
                        .collect()
                })
                .unwrap_or_default();
            stops.sort_by(|a, b| a.offset.total_cmp(&b.offset));
            if stops.len() >= 2 {
                let radial = g.child("path").is_some();
                let angle = g.child("lin").and_then(|l| l.num("ang")).map_or(0.0, |a| a / 60_000.0);
                return Ok(Some(Fill::LinearGradient {
                    angle: (angle + 90.0).rem_euclid(360.0),
                    stops,
                    shape: if radial { GradientShape::Radial } else { GradientShape::Linear },
                }));
            }
            return Ok(stops.into_iter().next().map(|s| Fill::Solid { color: s.color }));
        }
        if let Some(b) = pr.child("blipFill") {
            let tile = b.child("tile").is_some();
            return Ok(self.blip(pkg, b, part)?.map(|asset_id| Fill::Image {
                asset_id,
                fit: if tile { ImageFit::Cover } else { ImageFit::Stretch },
            }));
        }
        if let Some(r) = style_ref.filter(|r| r.num("idx").unwrap_or(0.0) > 0.0) {
            return Ok(self.color(r).map(|color| Fill::Solid { color }));
        }
        Ok(None)
    }

    /// `a:blip r:embed` 그림을 에셋으로 등록하고 id.
    fn blip(&mut self, pkg: &mut Package, blip_fill: &Node, part: &Part) -> Result<Option<String>> {
        let Some(rid) = blip_fill.child("blip").and_then(|b| b.attr("r:embed")) else {
            return Ok(None);
        };
        let Some(rel) = part.rels.get(rid).filter(|r| !r.external) else {
            return Ok(None);
        };
        if let Some(hit) = self.media.get(&rel.target) {
            return Ok(hit.clone());
        }
        let ext = rel.target.rsplit('.').next().unwrap_or_default().to_ascii_lowercase();
        let mime = match ext.as_str() {
            "png" => "image/png",
            "jpg" | "jpeg" | "jpe" => "image/jpeg",
            "gif" => "image/gif",
            "bmp" => "image/bmp",
            "webp" => "image/webp",
            "svg" => "image/svg+xml",
            _ => "",
        };
        let id = match (mime, pkg.bytes(&rel.target)?) {
            ("", _) | (_, None) => None,
            (mime, Some(bytes)) => {
                let size = if mime == "image/svg+xml" {
                    None
                } else {
                    image::ImageReader::new(Cursor::new(&bytes))
                        .with_guessed_format()
                        .ok()
                        .and_then(|r| r.into_dimensions().ok())
                };
                Some(register_asset(&mut self.doc, &mut self.assets, AssetKind::Image, mime, bytes, size).id)
            }
        };
        self.media.insert(rel.target.clone(), id.clone());
        Ok(id)
    }

    fn border(&self, ln: Option<&Node>, style_ref: Option<&Node>) -> Option<Border> {
        if let Some(ln) = ln {
            if ln.child("noFill").is_some() {
                return None;
            }
            let color = ln.child("solidFill").and_then(|s| self.color(s));
            let color = color.or_else(|| style_ref.filter(|r| r.num("idx").unwrap_or(0.0) > 0.0).and_then(|r| self.color(r)))?;
            let width = ln.num("w").map_or(1.0 * self.pt, |w| w / EMU_PER_PT * self.pt).max(0.5);
            let style = match ln.child("prstDash").and_then(|d| d.attr("val")) {
                Some("dot" | "sysDot") => BorderStyle::Dotted,
                Some("solid") | None => BorderStyle::Solid,
                Some(_) => BorderStyle::Dashed,
            };
            return Some(Border {
                width: (width * 100.0).round() / 100.0,
                color,
                style,
            });
        }
        let r = style_ref.filter(|r| r.num("idx").unwrap_or(0.0) > 0.0)?;
        Some(Border {
            width: (self.pt * 100.0).round() / 100.0,
            color: self.color(r)?,
            style: BorderStyle::Solid,
        })
    }

    #[allow(clippy::too_many_arguments)]
    fn tree(
        &mut self,
        pkg: &mut Package,
        tree: &Node,
        part: &Part,
        xf: Xf,
        layout: &Option<std::rc::Rc<Part>>,
        master: &Option<std::rc::Rc<Part>>,
        decor_only: bool,
        out: &mut Vec<Element>,
    ) -> Result<()> {
        for node in &tree.children {
            match local(&node.name) {
                "sp" | "cxnSp" => {
                    if decor_only && ph_of(node).is_some() {
                        continue;
                    }
                    self.shape(pkg, node, part, xf, layout, master, out)?;
                }
                "pic" => {
                    if decor_only && ph_of(node).is_some() {
                        continue;
                    }
                    self.picture(pkg, node, part, xf, out)?;
                }
                "graphicFrame" => {
                    if let Some(tbl) = node.find("tbl") {
                        self.table(node, tbl, xf, out);
                    }
                }
                "grpSp" => {
                    let Some(gx) = node.path(&["grpSpPr", "xfrm"]) else {
                        self.tree(pkg, node, part, xf, layout, master, decor_only, out)?;
                        continue;
                    };
                    let v = |n: &str, a: &str| gx.child(n).and_then(|c| c.num(a)).unwrap_or(0.0);
                    let (ox, oy, ow, oh) = xf.map(v("off", "x"), v("off", "y"), v("ext", "cx"), v("ext", "cy"));
                    let (ccx, ccy) = (v("chExt", "cx"), v("chExt", "cy"));
                    let inner = Xf {
                        ox,
                        oy,
                        sx: if ccx > 0.0 { ow / ccx } else { xf.sx },
                        sy: if ccy > 0.0 { oh / ccy } else { xf.sy },
                        cx: v("chOff", "x"),
                        cy: v("chOff", "y"),
                        rot: xf.rot + gx.num("rot").unwrap_or(0.0) / 60_000.0,
                    };
                    self.tree(pkg, node, part, inner, layout, master, decor_only, out)?;
                }
                "AlternateContent" => {
                    if let Some(fb) = node.child("Fallback") {
                        self.tree(pkg, fb, part, xf, layout, master, decor_only, out)?;
                    }
                }
                _ => {}
            }
        }
        Ok(())
    }

    /// 위치: 자기 `a:xfrm`, 없으면 레이아웃·마스터의 같은 개체 틀.
    fn frame(&self, node: &Node, xf: Xf, inherited: &[&Node]) -> Option<(Frame, bool, bool)> {
        let own = node
            .child("spPr")
            .or_else(|| node.child("grpSpPr"))
            .or_else(|| node.child("xfrm").map(|_| node));
        let x = own
            .and_then(|p| p.child("xfrm"))
            .filter(|x| x.child("off").is_some() && x.child("ext").is_some())
            .or_else(|| {
                inherited.iter().find_map(|n| {
                    n.path(&["spPr", "xfrm"])
                        .filter(|x| x.child("off").is_some() && x.child("ext").is_some())
                })
            })?;
        let v = |n: &str, a: &str| x.child(n).and_then(|c| c.num(a)).unwrap_or(0.0);
        let (ex, ey, ew, eh) = xf.map(v("off", "x"), v("off", "y"), v("ext", "cx"), v("ext", "cy"));
        let rot = (x.num("rot").unwrap_or(0.0) / 60_000.0 + xf.rot).rem_euclid(360.0);
        let frame = Frame {
            x: self.px(ex),
            y: self.px(ey),
            w: self.px(ew).max(1.0),
            h: self.px(eh).max(1.0),
            rotation: (rot * 100.0).round() / 100.0,
        };
        Some((frame, x.flag("flipH").unwrap_or(false), x.flag("flipV").unwrap_or(false)))
    }

    #[allow(clippy::too_many_arguments)]
    fn shape(
        &mut self,
        pkg: &mut Package,
        node: &Node,
        part: &Part,
        xf: Xf,
        layout: &Option<std::rc::Rc<Part>>,
        master: &Option<std::rc::Rc<Part>>,
        out: &mut Vec<Element>,
    ) -> Result<()> {
        let ph = ph_of(node);
        // 물려받는 개체 틀 (레이아웃, 마스터 순)
        let mut inherited: Vec<&Node> = vec![];
        if let Some((ty, idx)) = &ph {
            for p in [layout, master].into_iter().flatten() {
                if std::ptr::eq(p.as_ref(), part) {
                    continue;
                }
                if let Some(tree) = p.root.path(&["cSld", "spTree"])
                    && let Some(n) = find_ph(
                        tree,
                        ty,
                        *idx,
                        p.path == master.as_ref().map(|m| m.path.as_str()).unwrap_or_default(),
                    )
                {
                    inherited.push(n);
                }
            }
        }
        let Some((frame, flip_h, flip_v)) = self.frame(node, xf, &inherited) else {
            return Ok(());
        };
        let sp_pr = node.child("spPr");
        let style = node.child("style");
        let fill_ref = style.and_then(|s| s.child("fillRef"));
        let ln_ref = style.and_then(|s| s.child("lnRef"));

        let mut fill = match sp_pr {
            Some(pr) => self.fill(pkg, pr, part, fill_ref)?,
            None => None,
        };
        if fill.is_none() {
            for n in &inherited {
                if let Some(pr) = n.child("spPr")
                    && let Some(f) = self.fill(pkg, pr, part, None)?
                {
                    fill = Some(f);
                    break;
                }
            }
        }
        let fill = fill.unwrap_or_default();
        let border = self.border(sp_pr.and_then(|p| p.child("ln")), ln_ref);

        let prst = sp_pr
            .and_then(|p| p.child("prstGeom"))
            .and_then(|g| g.attr("prst"))
            .unwrap_or("rect");
        let custom = sp_pr.and_then(|p| p.child("custGeom")).is_some();
        let ln = sp_pr.and_then(|p| p.child("ln"));
        let arrow = |end: &str| {
            ln.and_then(|l| l.child(end))
                .and_then(|e| e.attr("type"))
                .is_some_and(|t| t != "none")
        };
        let kind = shape_kind(prst, arrow("headEnd"), arrow("tailEnd"), node.is("cxnSp"));

        // 텍스트
        let text = node.child("txBody").and_then(|tx| {
            let master_styles = master.as_ref().and_then(|m| m.root.child("txStyles"));
            let ty = ph.as_ref().map(|(t, _)| t.as_str());
            let mut lists: Vec<&Node> = vec![];
            let mut bodies: Vec<&Node> = vec![];
            if let Some(l) = tx.child("lstStyle") {
                lists.push(l);
            }
            if let Some(b) = tx.child("bodyPr") {
                bodies.push(b);
            }
            for n in &inherited {
                if let Some(t) = n.child("txBody") {
                    if let Some(l) = t.child("lstStyle") {
                        lists.push(l);
                    }
                    if let Some(b) = t.child("bodyPr") {
                        bodies.push(b);
                    }
                }
            }
            let is_title = matches!(ty, Some("title" | "ctrTitle"));
            let is_body = ph.is_some() && !is_title && !matches!(ty, Some("subTitle" | "dt" | "ftr" | "sldNum" | "hdr"));
            if let Some(ms) = master_styles {
                let s = if is_title {
                    ms.child("titleStyle")
                } else if ph.is_some() && ty != Some("dt") && ty != Some("ftr") && ty != Some("sldNum") {
                    ms.child("bodyStyle")
                } else {
                    ms.child("otherStyle")
                };
                if let Some(s) = s {
                    lists.push(s);
                }
            }
            let chain = Chain {
                lists,
                bodies,
                font_color: style.and_then(|s| s.child("fontRef")).and_then(|f| self.color(f)),
                bullets: is_body,
            };
            self.text(tx, &chain, is_title)
        });

        // 빈 개체 틀·투명 도형은 버린다 (편집 화면의 안내 문구만 있는 틀)
        let visible = !matches!(fill, Fill::None) || border.is_some();
        let is_rect = !custom && matches!(kind, ShapeKind::Rect);

        let mut style_out = Style {
            fill: fill.clone(),
            border: border.clone(),
            ..Default::default()
        };
        if prst == "roundRect" && !custom {
            let adj = sp_pr
                .and_then(|p| p.path(&["prstGeom", "avLst"]))
                .and_then(|a| a.children("gd").find(|g| g.attr("name") == Some("adj")))
                .and_then(|g| g.attr("fmla"))
                .and_then(|f| f.strip_prefix("val "))
                .and_then(|v| v.trim().parse::<f32>().ok())
                .unwrap_or(16_667.0);
            style_out.radius = ((frame.w.min(frame.h) * adj / 100_000.0) * 100.0).round() / 100.0;
        }
        let rounded_rect = prst == "roundRect" && !custom;

        match text {
            Some(t) if is_rect || rounded_rect => {
                // 사각형 + 글: 텍스트 상자 하나로 (채우기·테두리 포함)
                out.push(self.element(frame, style_out, Content::Text(t)));
            }
            Some(t) => {
                if visible {
                    out.push(self.element(
                        frame,
                        Style {
                            fill,
                            border,
                            ..Default::default()
                        },
                        shape_content(kind, flip_h, flip_v),
                    ));
                }
                out.push(self.element(frame, Style::default(), Content::Text(t)));
            }
            None if visible => {
                let content = if rounded_rect {
                    Content::Shape {
                        shape: ShapeKind::Rect,
                        adjust: vec![],
                        flip_h: false,
                        flip_v: false,
                    }
                } else {
                    shape_content(kind, flip_h, flip_v)
                };
                let st = if rounded_rect {
                    style_out
                } else {
                    Style {
                        fill,
                        border,
                        ..Default::default()
                    }
                };
                out.push(self.element(frame, st, content));
            }
            None => {}
        }
        Ok(())
    }

    fn element(&mut self, frame: Frame, style: Style, content: Content) -> Element {
        Element {
            id: self.doc.next_id("e"),
            frame,
            style,
            effects: vec![],
            animations: vec![],
            content,
            interactions: vec![],
            start_hidden: false,
            anchor: None,
            placeholder: None,
            lock_aspect: false,
            locked: false,
            web: Default::default(),
        }
    }

    fn picture(&mut self, pkg: &mut Package, node: &Node, part: &Part, xf: Xf, out: &mut Vec<Element>) -> Result<()> {
        let Some((frame, _, _)) = self.frame(node, xf, &[]) else {
            return Ok(());
        };
        let Some(bf) = node.child("blipFill") else { return Ok(()) };
        let Some(asset_id) = self.blip(pkg, bf, part)? else { return Ok(()) };
        let crop = bf
            .child("srcRect")
            .map(|r| {
                let f = |k: &str| (r.num(k).unwrap_or(0.0) / 100_000.0).clamp(0.0, 0.99);
                ImageCrop {
                    left: f("l"),
                    top: f("t"),
                    right: f("r"),
                    bottom: f("b"),
                }
            })
            .unwrap_or_default();
        let alt = node
            .path(&["nvPicPr", "cNvPr"])
            .and_then(|c| c.attr("descr"))
            .unwrap_or_default()
            .to_string();
        let border = self.border(node.path(&["spPr", "ln"]), node.path(&["style", "lnRef"]));
        let mut el = self.element(
            frame,
            Style {
                border,
                ..Default::default()
            },
            Content::Image {
                asset_id,
                alt,
                crop,
                mask: None,
            },
        );
        el.lock_aspect = true;
        out.push(el);
        Ok(())
    }

    fn table(&mut self, node: &Node, tbl: &Node, xf: Xf, out: &mut Vec<Element>) {
        let Some(x) = node.child("xfrm") else { return };
        let v = |n: &str, a: &str| x.child(n).and_then(|c| c.num(a)).unwrap_or(0.0);
        let (ex, ey, mut ew, mut eh) = xf.map(v("off", "x"), v("off", "y"), v("ext", "cx"), v("ext", "cy"));
        let cols: Vec<f32> = tbl
            .child("tblGrid")
            .map(|g| g.children("gridCol").map(|c| c.num("w").unwrap_or(1.0).max(1.0)).collect())
            .unwrap_or_default();
        let rows: Vec<&Node> = tbl.children("tr").collect();
        if cols.is_empty() || rows.is_empty() {
            return;
        }
        let (nr, nc) = (rows.len().min(crate::objects::TABLE_MAX), cols.len().min(crate::objects::TABLE_MAX));
        let row_h: Vec<f32> = rows.iter().take(nr).map(|r| r.num("h").unwrap_or(1.0).max(1.0)).collect();
        // 표 높이는 글에 맞춰 자라므로 ext 보다 행 높이 합이 더 정확할 때가 많다.
        ew = ew.max(cols.iter().take(nc).sum::<f32>() * xf.sx);
        eh = eh.max(row_h.iter().sum::<f32>() * xf.sy);
        let mut t = TableContent::new(nr, nc);
        let total_w: f32 = cols.iter().take(nc).sum();
        t.columns = cols
            .iter()
            .take(nc)
            .map(|w| (w / total_w * nc as f32 * 1000.0).round() / 1000.0)
            .collect();
        let total_h: f32 = row_h.iter().sum();
        let mut size: Option<f32> = None;
        for (ri, tr) in rows.iter().take(nr).enumerate() {
            t.rows[ri].height = (row_h[ri] / total_h * nr as f32 * 1000.0).round() / 1000.0;
            for (ci, tc) in tr.children("tc").take(nc).enumerate() {
                let mut cell = TableCell::default();
                if let Some(tx) = tc.child("txBody") {
                    cell.text = tx.children("p").map(|p| p.all_text()).collect::<Vec<_>>().join("\n");
                    if let Some(rpr) = tx.find("rPr") {
                        cell.bold = rpr.flag("b").unwrap_or(false);
                        cell.italic = rpr.flag("i").unwrap_or(false);
                        cell.color = rpr.child("solidFill").and_then(|s| self.color(s));
                        if size.is_none() {
                            size = rpr.num("sz").map(|s| s / 100.0 * self.pt);
                        }
                    }
                    cell.align = tx.find("pPr").and_then(|p| p.attr("algn")).map(align_of).unwrap_or_default();
                }
                if let Some(pr) = tc.child("tcPr") {
                    cell.fill = pr.child("solidFill").and_then(|s| self.color(s));
                }
                cell.col_span = tc.num("gridSpan").map_or(0, |n| n.max(0.0) as u32);
                cell.row_span = tc.num("rowSpan").map_or(0, |n| n.max(0.0) as u32);
                t.rows[ri].cells[ci] = cell;
            }
        }
        if let Some(pr) = tbl.child("tblPr") {
            t.header_row = pr.flag("firstRow").unwrap_or(false);
            t.banded_rows = pr.flag("bandRow").unwrap_or(false);
            t.first_column = pr.flag("firstCol").unwrap_or(false);
        }
        if let Some(s) = size {
            t.font_size = (s * 10.0).round() / 10.0;
        }
        let frame = Frame {
            x: self.px(ex),
            y: self.px(ey),
            w: self.px(ew).max(1.0),
            h: self.px(eh).max(1.0),
            rotation: 0.0,
        };
        out.push(self.element(frame, Style::default(), Content::Table(t)));
    }

    /// `p:txBody` → 텍스트. 글이 하나도 없으면 None.
    fn text(&self, tx: &Node, chain: &Chain, is_title: bool) -> Option<TextContent> {
        let paras: Vec<&Node> = tx.children("p").collect();
        if paras.iter().all(|p| p.all_text().trim().is_empty()) {
            return None;
        }
        let body = |name: &str| chain.bodies.iter().find_map(|b| b.attr(name));
        let vertical_align = match body("anchor") {
            Some("ctr") => VerticalAlign::Middle,
            Some("b") => VerticalAlign::Bottom,
            _ => VerticalAlign::Top,
        };
        let ins = |name: &str, def: f32| (body(name).and_then(|v| v.parse::<f32>().ok()).unwrap_or(def) * self.scale * 10.0).round() / 10.0;
        let inset = Some(Insets {
            left: ins("lIns", 91_440.0),
            top: ins("tIns", 45_720.0),
            right: ins("rIns", 91_440.0),
            bottom: ins("bIns", 45_720.0),
        });
        let autofit = if chain.bodies.iter().any(|b| b.child("normAutofit").is_some()) {
            AutoFit::Shrink
        } else {
            AutoFit::None
        };
        let font_scale = chain
            .bodies
            .first()
            .and_then(|b| b.child("normAutofit"))
            .and_then(|n| n.num("fontScale"))
            .map_or(1.0, |s| s / 100_000.0);

        let mut paragraphs = vec![];
        for p in paras {
            let ppr = p.child("pPr");
            let level = ppr.and_then(|n| n.num("lvl")).map_or(0, |l| l.clamp(0.0, 8.0) as u8);
            let levels: Vec<&Node> = ppr.into_iter().chain(chain.lvl(level)).collect();
            let pick = |name: &str| levels.iter().find_map(|n| n.attr(name));
            let pchild = |name: &str| levels.iter().find_map(|n| n.child(name));

            let mut para = Paragraph {
                level,
                ..Default::default()
            };
            para.align = pick("algn").map(align_of).unwrap_or_default();
            // 글머리 기호
            let bullet = levels.iter().find_map(|n| {
                if n.child("buNone").is_some() {
                    Some(None)
                } else if let Some(c) = n.child("buChar") {
                    Some(Some((ListKind::Bullet, c.attr("char").map(str::to_string), None)))
                } else {
                    n.child("buAutoNum").map(|a| {
                        Some((
                            ListKind::Ordered,
                            Some(numbering(a.attr("type").unwrap_or_default()).to_string()),
                            a.num("startAt").map(|s| s.max(1.0) as u32),
                        ))
                    })
                }
            });
            match bullet {
                Some(Some((kind, marker, start))) => {
                    para.list = Some(kind);
                    para.marker = marker.filter(|m| !m.is_empty());
                    para.start = start;
                }
                Some(None) => {}
                None if chain.bullets => para.list = Some(ListKind::Bullet),
                None => {}
            }
            let emu_px = |v: f32| (v * self.scale * 10.0).round() / 10.0;
            if let Some(m) = pick("marL").and_then(|v| v.parse::<f32>().ok()) {
                para.indent = Some(emu_px(m));
            }
            if let Some(i) = pick("indent").and_then(|v| v.parse::<f32>().ok()) {
                para.first_line = Some(emu_px(i));
            }
            if let Some(pct) = pchild("lnSpc").and_then(|s| s.child("spcPct")).and_then(|s| s.num("val")) {
                para.line_height = Some(((pct / 100_000.0) * 1.2 * 100.0).round() / 100.0);
            }
            let spacing = |name: &str| {
                pchild(name)
                    .and_then(|s| s.child("spcPts"))
                    .and_then(|s| s.num("val"))
                    .map(|v| ((v / 100.0) * self.pt * 10.0).round() / 10.0)
            };
            para.space_before = spacing("spcBef");
            para.space_after = spacing("spcAft");

            // 문단 기본 글자 서식 (defRPr 사슬)
            let defs: Vec<&Node> = levels.iter().filter_map(|n| n.child("defRPr")).collect();
            for r in &p.children {
                let text = match local(&r.name) {
                    "r" | "fld" => r.child("t").map(|t| t.text.clone()).unwrap_or_default(),
                    "br" => "\n".to_string(),
                    _ => continue,
                };
                let rpr = r.child("rPr");
                let props: Vec<&Node> = rpr.into_iter().chain(defs.iter().copied()).collect();
                let run = self.run(text, &props, chain, is_title, font_scale);
                para.runs.push(run);
            }
            if para.runs.is_empty() {
                let props: Vec<&Node> = p.child("endParaRPr").into_iter().chain(defs.iter().copied()).collect();
                para.runs.push(self.run(String::new(), &props, chain, is_title, font_scale));
                para.list = None;
            }
            paragraphs.push(para);
        }
        Some(TextContent {
            paragraphs,
            vertical_align,
            inset,
            autofit,
        })
    }

    fn run(&self, text: String, props: &[&Node], chain: &Chain, is_title: bool, font_scale: f32) -> Run {
        let pick = |name: &str| props.iter().find_map(|n| n.attr(name));
        let flag = |name: &str| props.iter().find_map(|n| n.flag(name)).unwrap_or(false);
        let mut run = Run::plain(text);
        let sz = pick("sz")
            .and_then(|v| v.parse::<f32>().ok())
            .unwrap_or(if is_title { 4400.0 } else { 1800.0 });
        run.size = Some(((sz / 100.0) * self.pt * font_scale * 10.0).round() / 10.0);
        run.bold = flag("b");
        run.italic = flag("i");
        run.underline = pick("u").is_some_and(|u| u != "none");
        run.strike = pick("strike").is_some_and(|s| s != "noStrike");
        run.script = match pick("baseline").and_then(|v| v.parse::<f32>().ok()) {
            Some(b) if b > 0.0 => Some(Script::Super),
            Some(b) if b < 0.0 => Some(Script::Sub),
            _ => None,
        };
        if let Some(spc) = pick("spc").and_then(|v| v.parse::<f32>().ok()).filter(|v| *v != 0.0) {
            run.letter_spacing = Some(((spc / 100.0) * self.pt * 10.0).round() / 10.0);
        }
        // 글자 색: 자기 rPr → 도형 스타일(fontRef) → 물려받은 기본값 → 테마 글자색
        let own = props.first().filter(|n| n.is("rPr") || n.is("endParaRPr"));
        run.color = own
            .and_then(|n| n.child("solidFill"))
            .and_then(|s| self.color(s))
            .or_else(|| chain.font_color.clone())
            .or_else(|| props.iter().find_map(|n| n.child("solidFill").and_then(|s| self.color(s))))
            .or_else(|| self.theme.scheme("tx1"));
        run.highlight = props.iter().find_map(|n| n.child("highlight").and_then(|h| self.color(h)));
        run.font = props
            .iter()
            .find_map(|n| n.child("latin").and_then(|l| l.attr("typeface")).and_then(|f| self.theme.font(f)));
        run
    }
}

fn shape_content(shape: ShapeKind, flip_h: bool, flip_v: bool) -> Content {
    Content::Shape {
        shape,
        adjust: vec![],
        flip_h,
        flip_v,
    }
}

/// 도형 `p:nvPr/p:ph` 의 (종류, 번호). 종류가 없으면 본문("").
fn ph_of(node: &Node) -> Option<(String, Option<u32>)> {
    let nv = node.children.iter().find(|c| local(&c.name).starts_with("nv"))?;
    let ph = nv.child("nvPr")?.child("ph")?;
    Some((ph.attr("type").unwrap_or_default().to_string(), ph.num("idx").map(|i| i as u32)))
}

/// 레이아웃(·마스터)에서 같은 개체 틀. 번호가 같으면 우선, 마스터는 종류로만 찾는다.
fn find_ph<'n>(tree: &'n Node, ty: &str, idx: Option<u32>, is_master: bool) -> Option<&'n Node> {
    let all: Vec<(&Node, String, Option<u32>)> = shapes_in(tree)
        .into_iter()
        .filter_map(|n| ph_of(n).map(|(t, i)| (n, t, i)))
        .collect();
    let norm = |t: &str| match t {
        "ctrTitle" => "title".to_string(),
        "" | "obj" => "body".to_string(),
        t => t.to_string(),
    };
    if !is_master
        && let Some(i) = idx
        && let Some(hit) = all.iter().find(|(_, _, j)| *j == Some(i))
    {
        return Some(hit.0);
    }
    let want = norm(ty);
    let want = if want == "subTitle" && is_master {
        "body".to_string()
    } else {
        want
    };
    all.iter().find(|(_, t, _)| norm(t) == want).map(|h| h.0)
}

fn shapes_in(tree: &Node) -> Vec<&Node> {
    let mut out = vec![];
    for c in &tree.children {
        match local(&c.name) {
            "sp" | "pic" => out.push(c),
            "grpSp" => out.extend(shapes_in(c)),
            _ => {}
        }
    }
    out
}

fn align_of(v: &str) -> TextAlign {
    match v {
        "ctr" => TextAlign::Center,
        "r" => TextAlign::Right,
        "just" | "dist" => TextAlign::Justify,
        _ => TextAlign::Left,
    }
}

fn numbering(ty: &str) -> &'static str {
    if ty.starts_with("alphaLc") {
        "lowerAlpha"
    } else if ty.starts_with("alphaUc") {
        "upperAlpha"
    } else if ty.starts_with("romanLc") {
        "lowerRoman"
    } else if ty.starts_with("romanUc") {
        "upperRoman"
    } else if ty.starts_with("hangul") || ty.starts_with("ea1Hangul") {
        "hangul"
    } else {
        "decimal"
    }
}

/// DrawingML 도형 이름 → 도형 종류. 모르는 모양은 사각형.
fn shape_kind(prst: &str, head: bool, tail: bool, connector: bool) -> ShapeKind {
    use ShapeKind as K;
    let line = |k: ShapeKind, a: ShapeKind, d: ShapeKind| match (head, tail) {
        (true, true) => d,
        (false, false) => k,
        _ => a,
    };
    match prst {
        "line" | "straightConnector1" => return line(K::StraightLine, K::LineArrow, K::LineDoubleArrow),
        p if p.starts_with("bentConnector") => return line(K::ElbowConnector, K::ElbowArrow, K::ElbowDoubleArrow),
        p if p.starts_with("curvedConnector") => return line(K::CurvedConnector, K::CurvedArrow, K::CurvedDoubleArrow),
        _ if connector => return line(K::StraightLine, K::LineArrow, K::LineDoubleArrow),
        "rtTriangle" => return K::RightTriangle,
        "rightArrow" => return K::ArrowRight,
        "leftArrow" => return K::ArrowLeft,
        "upArrow" => return K::ArrowUp,
        "downArrow" => return K::ArrowDown,
        "flowChartProcess" => return K::Rect,
        "flowChartAlternateProcess" => return K::RoundRect,
        "flowChartDecision" => return K::Diamond,
        "flowChartConnector" | "flowChartTerminator" => return K::Ellipse,
        "wedgeRoundRectCallout" => return K::WedgeRoundRectCallout,
        "borderCallout1" | "callout1" => return K::LineCallout1,
        "borderCallout2" | "callout2" => return K::LineCallout2,
        "borderCallout3" | "callout3" => return K::LineCallout3,
        _ => {}
    }
    serde_json::from_value::<ShapeKind>(serde_json::Value::String(prst.to_string())).unwrap_or(K::Rect)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xml_parses_entities_and_nesting() {
        let n = parse_xml(r#"<?xml version="1.0"?><a:p x="1 &amp; 2"><a:r><a:t>A&lt;B &#xAC00;</a:t></a:r><a:br/></a:p>"#).unwrap();
        assert_eq!(n.attr("x"), Some("1 & 2"));
        assert_eq!(n.child("r").unwrap().child("t").unwrap().text, "A<B 가");
        assert!(n.child("br").is_some());
    }

    #[test]
    fn resolve_paths() {
        assert_eq!(resolve("ppt/slides", "../media/image1.png"), "ppt/media/image1.png");
        assert_eq!(resolve("ppt", "slides/slide1.xml"), "ppt/slides/slide1.xml");
        assert_eq!(resolve("ppt/slides", "/ppt/media/a.png"), "ppt/media/a.png");
    }

    #[test]
    fn lum_mod_darkens() {
        let t = ThemeInfo::default();
        let ctx_color = |xml: &str| {
            let n = parse_xml(xml).unwrap();
            let ctx = Ctx {
                doc: Presentation::new("t"),
                assets: MemoryAssets::default(),
                theme: ThemeInfo {
                    colors: t.colors.clone(),
                    major: None,
                    minor: None,
                },
                scale: 1.0,
                pt: 1.0,
                media: HashMap::new(),
                parts: HashMap::new(),
            };
            ctx.color(&n)
        };
        assert_eq!(ctx_color(r#"<f><a:srgbClr val="FF0000"/></f>"#).as_deref(), Some("#ff0000"));
        assert_eq!(
            ctx_color(r#"<f><a:srgbClr val="FFFFFF"><a:lumMod val="50000"/></a:srgbClr></f>"#).as_deref(),
            Some("#808080")
        );
        assert_eq!(
            ctx_color(r#"<f><a:srgbClr val="000000"><a:alpha val="50000"/></a:srgbClr></f>"#).as_deref(),
            Some("#00000080")
        );
    }

    #[test]
    fn shape_names() {
        assert_eq!(shape_kind("ellipse", false, false, false), ShapeKind::Ellipse);
        assert_eq!(shape_kind("star5", false, false, false), ShapeKind::Star5);
        assert_eq!(shape_kind("straightConnector1", false, true, true), ShapeKind::LineArrow);
        assert_eq!(shape_kind("nonsense", false, false, false), ShapeKind::Rect);
    }
}

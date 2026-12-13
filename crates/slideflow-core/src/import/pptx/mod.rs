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
use crate::model::{AssetKind, Background, Border, BorderStyle, Fill, GradientShape, GradientStop, ImageFit, Presentation, Size, Slide};
use crate::{Error, Result};

mod color;
mod elements;
mod xml;

use color::{ThemeInfo, from_hsl, hex_of, hex6, preset_color, rgb_of, to_hsl};
use xml::{Node, local, parse_xml};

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
                let body = tree.children("sp").find(|sp| elements::ph_of(sp).is_some_and(|(t, _)| t == "body"));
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
}

#[cfg(test)]
mod tests {
    use super::elements::shape_kind;
    use super::*;
    use crate::model::ShapeKind;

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

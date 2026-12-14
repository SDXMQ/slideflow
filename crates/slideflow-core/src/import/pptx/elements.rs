//! PPTX 도형·그룹·그림·표·텍스트 변환.

use crate::Result;
use crate::model::*;
use crate::objects::{TableCell, TableContent};

use super::xml::{Node, local};
use super::{Chain, Ctx, Package, Part, Xf};

impl Ctx {
    #[allow(clippy::too_many_arguments)]
    pub(super) fn tree(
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
            name: None,
            hidden: false,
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
                decorative: false,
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
            ..Default::default()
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
pub(super) fn ph_of(node: &Node) -> Option<(String, Option<u32>)> {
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
pub(super) fn shape_kind(prst: &str, head: bool, tail: bool, connector: bool) -> ShapeKind {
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

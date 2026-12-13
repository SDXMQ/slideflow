//! PowerPoint 테마 색·글꼴 및 DrawingML 색 변환(HSL·lumMod·tint·shade).

use std::collections::HashMap;

use crate::model::{Background, FontRef, Presentation};

use super::xml::{Node, local};

// ───────────────────────── 테마 ─────────────────────────

#[derive(Default)]
pub(super) struct ThemeInfo {
    /// dk1, lt1, dk2, lt2, accent1..6, hlink, folHlink → `#rrggbb`
    pub(super) colors: HashMap<String, String>,
    pub(super) major: Option<String>,
    pub(super) minor: Option<String>,
}

impl ThemeInfo {
    pub(super) fn parse(root: &Node) -> Self {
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

    pub(super) fn scheme(&self, name: &str) -> Option<String> {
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

    pub(super) fn font(&self, face: &str) -> Option<String> {
        match face {
            "+mj-lt" | "+mj-ea" => self.major.clone(),
            "+mn-lt" | "+mn-ea" => self.minor.clone(),
            f if f.starts_with('+') || f.is_empty() => None,
            f => Some(f.to_string()),
        }
    }

    pub(super) fn apply(&self, doc: &mut Presentation) {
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

pub(super) fn hex6(v: &str) -> Option<String> {
    (v.len() == 6 && v.bytes().all(|b| b.is_ascii_hexdigit())).then(|| format!("#{}", v.to_ascii_lowercase()))
}

pub(super) fn preset_color(name: &str) -> Option<&'static str> {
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

pub(super) fn rgb_of(hex: &str) -> (f32, f32, f32) {
    let v = u32::from_str_radix(hex.trim_start_matches('#').get(..6).unwrap_or("000000"), 16).unwrap_or(0);
    (
        ((v >> 16) & 255) as f32 / 255.0,
        ((v >> 8) & 255) as f32 / 255.0,
        (v & 255) as f32 / 255.0,
    )
}

pub(super) fn to_hsl((r, g, b): (f32, f32, f32)) -> (f32, f32, f32) {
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

pub(super) fn from_hsl((h, s, l): (f32, f32, f32)) -> (f32, f32, f32) {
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

pub(super) fn hex_of((r, g, b): (f32, f32, f32), alpha: f32) -> String {
    let c = |v: f32| (v.clamp(0.0, 1.0) * 255.0).round() as u8;
    if alpha < 0.999 {
        format!("#{:02x}{:02x}{:02x}{:02x}", c(r), c(g), c(b), c(alpha))
    } else {
        format!("#{:02x}{:02x}{:02x}", c(r), c(g), c(b))
    }
}

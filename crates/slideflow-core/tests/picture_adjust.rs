//! 그림 보정 (Effect::PictureAdjust): 직렬화와 `<img>` filter 내보내기.

use slideflow_core::Presentation;
use slideflow_core::export::html::{self, AssetResolver};
use slideflow_core::model::*;

struct FakeAssets;
impl AssetResolver for FakeAssets {
    fn url(&self, a: &Asset) -> Option<String> {
        Some(format!("assets/{}", a.path))
    }
}

fn doc_with_picture(effects: serde_json::Value) -> Presentation {
    let mut doc = Presentation::new("그림");
    doc.assets.push(
        serde_json::from_value(serde_json::json!({
            "id": "a1", "kind": "image", "path": "a1.png", "mime": "image/png", "hash": "x"
        }))
        .unwrap(),
    );
    let el: Element = serde_json::from_value(serde_json::json!({
        "id": "p1",
        "frame": { "x": 0, "y": 0, "w": 400, "h": 300 },
        "style": { "opacity": 1 },
        "effects": effects,
        "animations": [],
        "content": { "type": "image", "assetId": "a1", "alt": "고양이" }
    }))
    .unwrap();
    doc.slides[0].elements.push(el);
    doc
}

#[test]
fn picture_adjust_round_trips_and_defaults() {
    let doc = doc_with_picture(serde_json::json!([{ "type": "pictureAdjust", "brightness": 0.2, "recolor": "grayscale" }]));
    let fx = &doc.slides[0].elements[0].effects[0];
    assert_eq!(
        fx,
        &Effect::PictureAdjust {
            brightness: 0.2,
            contrast: 0.0,
            saturation: 0.0,
            hue: 0.0,
            recolor: Some(Recolor::Grayscale)
        }
    );
    let json = serde_json::to_value(fx).unwrap();
    assert_eq!(json["type"], "pictureAdjust");
    assert_eq!(json["recolor"], "grayscale");
}

#[test]
fn picture_filter_goes_on_the_img_not_the_box() {
    let doc = doc_with_picture(
        serde_json::json!([{ "type": "pictureAdjust", "brightness": 0.2, "contrast": -0.3, "saturation": 1, "hue": 390 }]),
    );
    let id = doc.slides[0].id.clone();
    let out = html::render_slide_fragment(&doc, &id, &FakeAssets).unwrap();
    let img = out.split("<img").nth(1).expect("img");
    assert!(
        img.contains("filter:brightness(1.2) contrast(0.7) saturate(3) hue-rotate(30deg)"),
        "{img}"
    );
}

#[test]
fn neutral_adjust_adds_no_filter_and_bad_numbers_are_ignored() {
    let doc = doc_with_picture(serde_json::json!([{ "type": "pictureAdjust" }]));
    let id = doc.slides[0].id.clone();
    let out = html::render_slide_fragment(&doc, &id, &FakeAssets).unwrap();
    assert!(!out.contains("filter:"), "{out}");
    assert_eq!(
        Effect::picture_filter(&[Effect::PictureAdjust {
            brightness: f32::NAN,
            contrast: 5.0,
            saturation: 0.0,
            hue: 0.0,
            recolor: Some(Recolor::Sepia)
        }]),
        Some("sepia(1) contrast(2)".into())
    );
}

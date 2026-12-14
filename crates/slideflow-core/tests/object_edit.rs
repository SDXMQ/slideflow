//! 개체 편집 기본기: 그림 자르기·도형 모양 오리기, 표 셀 병합, 개체 잠금.

use slideflow_core::export::html::{DataUriResolver, ExportOptions, render_deck};
use slideflow_core::model::*;
use slideflow_core::objects::{TableCell, TableContent};
use slideflow_core::{Command, MemoryAssets, sample};

fn doc_with_picture(crop: ImageCrop, mask: Option<ShapeKind>) -> (Presentation, MemoryAssets) {
    let mut doc = sample::demo();
    doc.assets.push(Asset {
        id: "pic".into(),
        kind: AssetKind::Image,
        path: "assets/pic.png".into(),
        mime: "image/png".into(),
        hash: String::new(),
        width: Some(4),
        height: Some(4),
    });
    let mut store = MemoryAssets::default();
    store.insert("assets/pic.png", vec![137, 80, 78, 71, 1, 2, 3]);
    let mut el = doc.slides[0].elements[0].clone();
    el.id = "img1".into();
    el.frame = Frame {
        x: 10.0,
        y: 10.0,
        w: 200.0,
        h: 100.0,
        rotation: 0.0,
    };
    el.style = Style::default();
    el.placeholder = None;
    el.content = Content::Image {
        asset_id: "pic".into(),
        alt: "그림".into(),
        crop,
        mask,
        decorative: false,
    };
    doc.slides[0].elements.push(el);
    (doc, store)
}

fn element_html(html: &str, id: &str) -> String {
    let at = html.find(&format!("data-el-id=\"{id}\"")).expect("요소");
    let end = html[at..].find("</div>\n").unwrap();
    html[at..at + end].to_string()
}

#[test]
fn uncropped_picture_covers_frame() {
    let (doc, store) = doc_with_picture(ImageCrop::default(), None);
    let html = render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let el = element_html(&html, "img1");
    assert!(el.contains("object-fit:cover"));
    assert!(!el.contains("sf-crop"));
    let json = serde_json::to_string(&doc).unwrap();
    assert!(!json.contains("\"crop\""), "자르지 않은 그림은 crop 을 저장하지 않음");
}

#[test]
fn cropped_picture_places_source_by_fractions() {
    let crop = ImageCrop {
        left: 0.25,
        top: 0.0,
        right: 0.25,
        bottom: 0.5,
    };
    let (doc, store) = doc_with_picture(crop, None);
    let html = render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let el = element_html(&html, "img1");
    assert!(el.contains("class=\"sf-crop\""));
    assert!(el.contains("overflow:hidden"));
    // 보이는 너비 0.5 → 원본은 200%, 왼쪽으로 0.25/0.5 = 50% 밀림
    assert!(el.contains("left:-50%"), "{el}");
    assert!(el.contains("width:200%"), "{el}");
    assert!(el.contains("height:200%"), "{el}");
    assert!(el.contains("top:0%") || el.contains("top:-0%"), "{el}");

    let back: Presentation = serde_json::from_str(&serde_json::to_string(&doc).unwrap()).unwrap();
    let img = back.slides[0].elements.iter().find(|e| e.id == "img1").unwrap();
    assert!(matches!(&img.content, Content::Image { crop: c, .. } if *c == crop));
}

#[test]
fn broken_crop_values_fall_back_to_cover() {
    let crop = ImageCrop {
        left: 0.6,
        top: f32::NAN,
        right: 0.6,
        bottom: 0.0,
    };
    assert!(crop.visible().is_none());
    let (doc, store) = doc_with_picture(crop, None);
    let html = render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    assert!(element_html(&html, "img1").contains("object-fit:cover"));
}

#[test]
fn masked_picture_is_clipped_to_shape_with_border_overlay() {
    let (mut doc, store) = doc_with_picture(ImageCrop::default(), Some(ShapeKind::Ellipse));
    let el = doc.slides[0].elements.iter_mut().find(|e| e.id == "img1").unwrap();
    el.style.border = Some(Border {
        width: 3.0,
        color: "#ff0000".into(),
        style: BorderStyle::Solid,
    });
    let html = render_deck(&doc, &DataUriResolver(&store), &ExportOptions::default());
    let el = element_html(&html, "img1");
    assert!(el.contains("clip-path:path('M"), "{el}");
    assert!(el.contains("class=\"sf-crop-line\""));
    assert!(el.contains("stroke=\"#ff0000\""));
    // 사각 CSS 테두리는 쓰지 않는다
    assert!(!el.contains("border:3px"), "{el}");
}

#[test]
fn merged_cells_render_with_spans_and_skip_covered() {
    let mut t = TableContent::new(3, 3);
    t.rows[0].cells[0] = TableCell {
        text: "합친 칸".into(),
        col_span: 2,
        row_span: 2,
        ..Default::default()
    };
    t.rows[1].cells[1].text = "가려짐".into();
    // 표 밖으로 나가는 병합은 잘린다
    t.rows[2].cells[2].col_span = 5;
    assert!(t.validate().is_ok());
    let owner = t.covering();
    assert_eq!(owner[1][1], (0, 0));
    assert_eq!(owner[0][2], (0, 2));
    assert_eq!(t.span_at(2, 2), (1, 1));

    let mut doc = sample::demo();
    let mut el = doc.slides[0].elements[0].clone();
    el.id = "tbl".into();
    el.placeholder = None;
    el.content = Content::Table(t);
    doc.slides[0].elements.push(el);
    let html = render_deck(&doc, &DataUriResolver(&MemoryAssets::default()), &ExportOptions::default());
    let el = element_html(&html, "tbl");
    assert!(el.contains("data-cell=\"0,0\" colspan=\"2\" rowspan=\"2\""), "{el}");
    assert!(!el.contains("data-cell=\"1,1\""));
    assert!(!el.contains("가려짐"));
    assert!(el.contains("data-cell=\"2,2\" style="));
    let json = serde_json::to_string(&doc).unwrap();
    assert!(json.contains("\"colSpan\":2"));
    assert!(!json.contains("\"colSpan\":1"));
}

#[test]
fn overlapping_merges_keep_the_first() {
    let mut t = TableContent::new(2, 3);
    t.rows[0].cells[1].row_span = 2;
    t.rows[1].cells[0].col_span = 3; // (1,1) 은 이미 위 칸이 차지함
    let owner = t.covering();
    assert_eq!(owner[1][1], (0, 1));
    assert_eq!(owner[1][0], (1, 0));
    assert_eq!(owner[1][2], (1, 2));
}

#[test]
fn lock_round_trip_and_undo() {
    let mut doc = sample::demo();
    let id = doc.slides[0].elements[0].id.clone();
    let inv = Command::SetLocked {
        element_id: id.clone(),
        locked: true,
    }
    .apply(&mut doc)
    .unwrap();
    let json = serde_json::to_string(&doc).unwrap();
    assert!(json.contains("\"locked\":true"));
    let back: Presentation = serde_json::from_str(&json).unwrap();
    assert!(back.slides[0].elements[0].locked);
    inv.apply(&mut doc).unwrap();
    assert!(!serde_json::to_string(&doc).unwrap().contains("\"locked\""));
}

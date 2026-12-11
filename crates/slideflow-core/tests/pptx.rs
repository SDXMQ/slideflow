//! PPTX 가져오기: 테스트 안에서 만든 작은 .pptx 를 읽어 본다.

use std::io::{Cursor, Write};

use slideflow_core::assets::AssetStore;
use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::format::sflow;
use slideflow_core::import::pptx;
use slideflow_core::model::*;
use slideflow_core::objects::TableContent;

const NS: &str = r#"xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main""#;
const REL: &str = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";

fn rels(items: &[(&str, &str, &str)]) -> String {
    let mut s = String::from(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">"#,
    );
    for (id, ty, target) in items {
        s.push_str(&format!(r#"<Relationship Id="{id}" Type="{REL}/{ty}" Target="{target}"/>"#));
    }
    s.push_str("</Relationships>");
    s
}

fn png() -> Vec<u8> {
    let img = image::RgbImage::from_pixel(4, 2, image::Rgb([200, 10, 10]));
    let mut out = Cursor::new(vec![]);
    img.write_to(&mut out, image::ImageFormat::Png).unwrap();
    out.into_inner()
}

fn build() -> Vec<u8> {
    let presentation = format!(
        r#"<?xml version="1.0" encoding="UTF-8"?><p:presentation {NS}><p:sldIdLst><p:sldId id="256" r:id="rId2"/><p:sldId id="257" r:id="rId3"/></p:sldIdLst><p:sldSz cx="12192000" cy="6858000"/></p:presentation>"#
    );
    let theme = format!(
        r#"<a:theme {NS} name="Office"><a:themeElements><a:clrScheme name="Office"><a:dk1><a:sysClr val="windowText" lastClr="000000"/></a:dk1><a:lt1><a:sysClr val="window" lastClr="FFFFFF"/></a:lt1><a:dk2><a:srgbClr val="0E2841"/></a:dk2><a:lt2><a:srgbClr val="E8E8E8"/></a:lt2><a:accent1><a:srgbClr val="4472C4"/></a:accent1><a:accent2><a:srgbClr val="ED7D31"/></a:accent2></a:clrScheme><a:fontScheme name="Office"><a:majorFont><a:latin typeface="Aptos Display"/></a:majorFont><a:minorFont><a:latin typeface="Aptos"/></a:minorFont></a:fontScheme></a:themeElements></a:theme>"#
    );
    let xfrm = |x: i64, y: i64, w: i64, h: i64| format!(r#"<a:xfrm><a:off x="{x}" y="{y}"/><a:ext cx="{w}" cy="{h}"/></a:xfrm>"#);
    let master = format!(
        r#"<p:sldMaster {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FAFAFA"/></a:solidFill></p:bgPr></p:bg><p:spTree>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>{t}</p:spPr><p:txBody><a:bodyPr anchor="ctr"/><a:p><a:r><a:t>마스터 제목</a:t></a:r></a:p></p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Body"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr>{b}</p:spPr></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="4" name="Bar"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{d}<a:prstGeom prst="rect"/><a:solidFill><a:schemeClr val="accent1"/></a:solidFill></p:spPr></p:sp>
</p:spTree></p:cSld><p:txStyles><p:titleStyle><a:lvl1pPr algn="l"><a:defRPr sz="4400" b="1"><a:solidFill><a:schemeClr val="tx1"/></a:solidFill><a:latin typeface="+mj-lt"/></a:defRPr></a:lvl1pPr></p:titleStyle><p:bodyStyle><a:lvl1pPr marL="228600" indent="-228600"><a:buChar char="•"/><a:defRPr sz="2800"/></a:lvl1pPr><a:lvl2pPr marL="685800" indent="-228600"><a:buChar char="–"/><a:defRPr sz="2400"/></a:lvl2pPr></p:bodyStyle><p:otherStyle><a:lvl1pPr><a:defRPr sz="1800"/></a:lvl1pPr></p:otherStyle></p:txStyles></p:sldMaster>"#,
        t = xfrm(838200, 365125, 10515600, 1325563),
        b = xfrm(838200, 1825625, 10515600, 4351338),
        d = xfrm(0, 6705600, 12192000, 152400),
    );
    let layout = format!(
        r#"<p:sldLayout {NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Title"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr>{t}</p:spPr></p:sp></p:spTree></p:cSld></p:sldLayout>"#,
        t = xfrm(1524000, 0, 9144000, 1143000),
    );
    let slide1 = format!(
        r#"<p:sld {NS}><p:cSld><p:bg><p:bgPr><a:solidFill><a:srgbClr val="FFF2CC"/></a:solidFill></p:bgPr></p:bg><p:spTree>
<p:sp><p:nvSpPr><p:cNvPr id="2" name="Title 1"/><p:cNvSpPr/><p:nvPr><p:ph type="title"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:lstStyle/><a:p><a:r><a:rPr lang="ko-KR"/><a:t>분기 보고 &amp; 계획</a:t></a:r></a:p></p:txBody></p:sp>
<p:sp><p:nvSpPr><p:cNvPr id="3" name="Content 2"/><p:cNvSpPr/><p:nvPr><p:ph idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr><a:normAutofit/></a:bodyPr><a:p><a:r><a:rPr b="1"><a:solidFill><a:srgbClr val="C00000"/></a:solidFill></a:rPr><a:t>매출</a:t></a:r><a:r><a:t> 12% 증가</a:t></a:r></a:p><a:p><a:pPr lvl="1"/><a:r><a:t>세부 항목</a:t></a:r></a:p><a:p><a:pPr><a:buNone/></a:pPr><a:r><a:t>기호 없음</a:t></a:r><a:br/><a:r><a:t>둘째 줄</a:t></a:r></a:p></p:txBody></p:sp>
<p:pic><p:nvPicPr><p:cNvPr id="4" name="Picture" descr="빨간 그림"/><p:cNvPicPr/><p:nvPr/></p:nvPicPr><p:blipFill><a:blip r:embed="rId2"/><a:srcRect l="10000" r="20000"/><a:stretch><a:fillRect/></a:stretch></p:blipFill><p:spPr>{pic}<a:prstGeom prst="rect"/></p:spPr></p:pic>
<p:sp><p:nvSpPr><p:cNvPr id="5" name="Oval"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{oval}<a:prstGeom prst="ellipse"/></p:spPr><p:style><a:lnRef idx="2"><a:schemeClr val="accent1"><a:shade val="50000"/></a:schemeClr></a:lnRef><a:fillRef idx="1"><a:schemeClr val="accent1"/></a:fillRef><a:effectRef idx="0"><a:schemeClr val="accent1"/></a:effectRef><a:fontRef idx="minor"><a:schemeClr val="lt1"/></a:fontRef></p:style><p:txBody><a:bodyPr anchor="ctr"/><a:p><a:pPr algn="ctr"/><a:r><a:t>원</a:t></a:r></a:p></p:txBody></p:sp>
<p:grpSp><p:nvGrpSpPr><p:cNvPr id="6" name="Group"/><p:cNvGrpSpPr/><p:nvPr/></p:nvGrpSpPr><p:grpSpPr><a:xfrm><a:off x="6096000" y="3429000"/><a:ext cx="1219200" cy="609600"/><a:chOff x="0" y="0"/><a:chExt cx="2438400" cy="1219200"/></a:xfrm></p:grpSpPr>
<p:sp><p:nvSpPr><p:cNvPr id="7" name="Child"/><p:cNvSpPr/><p:nvPr/></p:nvSpPr><p:spPr>{child}<a:prstGeom prst="star5"/><a:solidFill><a:srgbClr val="00B050"/></a:solidFill><a:ln w="25400"><a:solidFill><a:srgbClr val="000000"/></a:solidFill><a:prstDash val="dash"/></a:ln></p:spPr></p:sp></p:grpSp>
<p:graphicFrame><p:nvGraphicFramePr><p:cNvPr id="8" name="Table"/><p:cNvGraphicFramePr/><p:nvPr/></p:nvGraphicFramePr><p:xfrm><a:off x="0" y="5486400"/><a:ext cx="6096000" cy="740000"/></p:xfrm><a:graphic><a:graphicData uri="http://schemas.openxmlformats.org/drawingml/2006/table"><a:tbl><a:tblPr firstRow="1" bandRow="1"/><a:tblGrid><a:gridCol w="4064000"/><a:gridCol w="2032000"/></a:tblGrid><a:tr h="370840"><a:tc><a:txBody><a:bodyPr/><a:p><a:r><a:rPr sz="1400" b="1"/><a:t>항목</a:t></a:r></a:p></a:txBody><a:tcPr><a:solidFill><a:srgbClr val="1F4E79"/></a:solidFill></a:tcPr></a:tc><a:tc><a:txBody><a:bodyPr/><a:p><a:pPr algn="r"/><a:r><a:t>값</a:t></a:r></a:p></a:txBody></a:tc></a:tr><a:tr h="370840"><a:tc gridSpan="2"><a:txBody><a:bodyPr/><a:p><a:r><a:t>합계</a:t></a:r></a:p></a:txBody></a:tc><a:tc hMerge="1"><a:txBody><a:bodyPr/><a:p/></a:txBody></a:tc></a:tr></a:tbl></a:graphicData></a:graphic></p:graphicFrame>
<p:sp><p:nvSpPr><p:cNvPr id="9" name="Empty"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="2"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp>
</p:spTree></p:cSld></p:sld>"#,
        pic = xfrm(9144000, 1828800, 1828800, 914400),
        oval = xfrm(1219200, 3657600, 1828800, 1828800),
        child = xfrm(0, 0, 2438400, 1219200),
    );
    let slide2 = format!(r#"<p:sld {NS} show="0"><p:cSld><p:spTree/></p:cSld></p:sld>"#);
    let notes = format!(
        r#"<p:notes {NS}><p:cSld><p:spTree><p:sp><p:nvSpPr><p:cNvPr id="2" name="Slide Image"/><p:cNvSpPr/><p:nvPr><p:ph type="sldImg"/></p:nvPr></p:nvSpPr><p:spPr/></p:sp><p:sp><p:nvSpPr><p:cNvPr id="3" name="Notes"/><p:cNvSpPr/><p:nvPr><p:ph type="body" idx="1"/></p:nvPr></p:nvSpPr><p:spPr/><p:txBody><a:bodyPr/><a:p><a:r><a:t>천천히 말하기</a:t></a:r></a:p><a:p><a:r><a:t>질문 받기</a:t></a:r></a:p></p:txBody></p:sp></p:spTree></p:cSld></p:notes>"#
    );
    let core = r#"<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>분기 보고</dc:title></cp:coreProperties>"#;

    let files: Vec<(&str, Vec<u8>)> = vec![
        ("[Content_Types].xml", b"<Types/>".to_vec()),
        ("docProps/core.xml", core.as_bytes().to_vec()),
        ("ppt/presentation.xml", presentation.into_bytes()),
        (
            "ppt/_rels/presentation.xml.rels",
            rels(&[
                ("rId1", "theme", "theme/theme1.xml"),
                ("rId2", "slide", "slides/slide1.xml"),
                ("rId3", "slide", "slides/slide2.xml"),
            ])
            .into_bytes(),
        ),
        ("ppt/theme/theme1.xml", theme.into_bytes()),
        ("ppt/slideMasters/slideMaster1.xml", master.into_bytes()),
        (
            "ppt/slideMasters/_rels/slideMaster1.xml.rels",
            rels(&[("rId1", "theme", "../theme/theme1.xml")]).into_bytes(),
        ),
        ("ppt/slideLayouts/slideLayout1.xml", layout.into_bytes()),
        (
            "ppt/slideLayouts/_rels/slideLayout1.xml.rels",
            rels(&[("rId1", "slideMaster", "../slideMasters/slideMaster1.xml")]).into_bytes(),
        ),
        ("ppt/slides/slide1.xml", slide1.into_bytes()),
        (
            "ppt/slides/_rels/slide1.xml.rels",
            rels(&[
                ("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml"),
                ("rId2", "image", "../media/image1.png"),
                ("rId3", "notesSlide", "../notesSlides/notesSlide1.xml"),
            ])
            .into_bytes(),
        ),
        ("ppt/slides/slide2.xml", slide2.into_bytes()),
        (
            "ppt/slides/_rels/slide2.xml.rels",
            rels(&[("rId1", "slideLayout", "../slideLayouts/slideLayout1.xml")]).into_bytes(),
        ),
        ("ppt/notesSlides/notesSlide1.xml", notes.into_bytes()),
        ("ppt/media/image1.png", png()),
    ];
    let mut out = Cursor::new(vec![]);
    let mut zip = zip::ZipWriter::new(&mut out);
    let opts = zip::write::SimpleFileOptions::default().compression_method(zip::CompressionMethod::Deflated);
    for (name, bytes) in files {
        zip.start_file(name, opts).unwrap();
        zip.write_all(&bytes).unwrap();
    }
    zip.finish().unwrap();
    out.into_inner()
}

fn text_of(el: &Element) -> String {
    match &el.content {
        Content::Text(t) => t
            .paragraphs
            .iter()
            .map(|p| p.runs.iter().map(|r| r.text.as_str()).collect::<String>())
            .collect::<Vec<_>>()
            .join("|"),
        _ => String::new(),
    }
}

#[test]
fn imports_slides_text_shapes_pictures_tables() {
    let (doc, assets) = pptx::import(&build()).unwrap();
    assert_eq!(doc.meta.title, "분기 보고");
    assert_eq!((doc.meta.size.width, doc.meta.size.height), (1920, 1080));
    assert_eq!(doc.theme.colors[1], "#4472c4");
    assert_eq!(doc.theme.fonts.heading.family, "Aptos Display");
    assert_eq!(doc.slides.len(), 2);
    assert!(!doc.slides[0].hidden);
    assert!(doc.slides[1].hidden, "show=0 은 숨긴 슬라이드");

    let s = &doc.slides[0];
    assert_eq!(s.background, Some(Background::Solid { color: "#fff2cc".into() }));
    assert_eq!(s.notes, "천천히 말하기\n질문 받기");
    // 슬라이드 2는 자기 배경이 없어 마스터 배경을 물려받는다
    assert_eq!(doc.slides[1].background, Some(Background::Solid { color: "#fafafa".into() }));

    // 마스터 장식 막대: 잠긴 사각형, 테마 강조색
    let bar = &s.elements[0];
    assert!(bar.locked);
    assert!(matches!(
        bar.content,
        Content::Shape {
            shape: ShapeKind::Rect,
            ..
        }
    ));
    assert_eq!(bar.style.fill, Fill::Solid { color: "#4472c4".into() });
    assert_eq!(bar.frame.y, 1056.0);

    // 제목: 레이아웃 위치, 마스터 글 스타일 (44pt = 88px, 굵게, 제목 글꼴)
    let title = s.elements.iter().find(|e| text_of(e) == "분기 보고 & 계획").expect("제목");
    assert_eq!(
        (title.frame.x, title.frame.y, title.frame.w, title.frame.h),
        (240.0, 0.0, 1440.0, 180.0)
    );
    let Content::Text(t) = &title.content else { unreachable!() };
    let r = &t.paragraphs[0].runs[0];
    assert_eq!(r.size, Some(88.0));
    assert!(r.bold);
    assert_eq!(r.font.as_deref(), Some("Aptos Display"));
    assert_eq!(r.color.as_deref(), Some("#000000"));
    assert_eq!(t.vertical_align, VerticalAlign::Middle, "마스터 bodyPr anchor");
    assert!(t.paragraphs[0].list.is_none());

    // 본문: 마스터 위치, 글머리 기호·수준·크기
    let body = s.elements.iter().find(|e| text_of(e).starts_with("매출")).expect("본문");
    assert_eq!((body.frame.x, body.frame.y), (132.0, 287.5));
    let Content::Text(t) = &body.content else { unreachable!() };
    assert_eq!(t.autofit, AutoFit::Shrink);
    let p0 = &t.paragraphs[0];
    assert_eq!(p0.list, Some(ListKind::Bullet));
    assert_eq!(p0.marker.as_deref(), Some("•"));
    assert_eq!(p0.runs[0].size, Some(56.0));
    assert!(p0.runs[0].bold && !p0.runs[1].bold);
    assert_eq!(p0.runs[0].color.as_deref(), Some("#c00000"));
    assert_eq!(p0.indent, Some(36.0));
    assert_eq!(p0.first_line, Some(-36.0));
    let p1 = &t.paragraphs[1];
    assert_eq!((p1.level, p1.marker.as_deref(), p1.runs[0].size), (1, Some("–"), Some(48.0)));
    let p2 = &t.paragraphs[2];
    assert!(p2.list.is_none(), "buNone");
    assert_eq!(p2.runs.iter().map(|r| r.text.as_str()).collect::<String>(), "기호 없음\n둘째 줄");

    // 그림: 에셋 등록, 자르기, 대체 텍스트
    let pic = s
        .elements
        .iter()
        .find(|e| matches!(e.content, Content::Image { .. }))
        .expect("그림");
    let Content::Image { asset_id, alt, crop, .. } = &pic.content else {
        unreachable!()
    };
    assert_eq!(alt, "빨간 그림");
    assert_eq!((crop.left, crop.right), (0.1, 0.2));
    let asset = doc.assets.iter().find(|a| &a.id == asset_id).unwrap();
    assert_eq!((asset.mime.as_str(), asset.width, asset.height), ("image/png", Some(4), Some(2)));
    assert!(assets.get(&asset.path).is_some());
    assert_eq!((pic.frame.x, pic.frame.y, pic.frame.w, pic.frame.h), (1440.0, 288.0, 288.0, 144.0));

    // 타원 + 글: 도형(style 채우기·선) 위에 텍스트 상자, 글자색은 fontRef
    let oval_i = s
        .elements
        .iter()
        .position(|e| {
            matches!(
                e.content,
                Content::Shape {
                    shape: ShapeKind::Ellipse,
                    ..
                }
            )
        })
        .expect("타원");
    let oval = &s.elements[oval_i];
    assert_eq!(oval.style.fill, Fill::Solid { color: "#4472c4".into() });
    assert!(oval.style.border.as_ref().is_some_and(|b| b.color == "#223962"));
    let label = &s.elements[oval_i + 1];
    assert_eq!(text_of(label), "원");
    assert_eq!(label.frame, oval.frame);
    let Content::Text(t) = &label.content else { unreachable!() };
    assert_eq!(t.paragraphs[0].align, TextAlign::Center);
    assert_eq!(t.paragraphs[0].runs[0].color.as_deref(), Some("#ffffff"));

    // 그룹 안 별: 그룹 비율(절반)로 줄어 슬라이드 좌표로
    let star = s
        .elements
        .iter()
        .find(|e| {
            matches!(
                e.content,
                Content::Shape {
                    shape: ShapeKind::Star5,
                    ..
                }
            )
        })
        .expect("별");
    assert_eq!(
        (star.frame.x, star.frame.y, star.frame.w, star.frame.h),
        (960.0, 540.0, 192.0, 96.0)
    );
    let b = star.style.border.as_ref().unwrap();
    assert_eq!((b.width, b.style), (4.0, BorderStyle::Dashed));

    // 표
    let tbl = s.elements.iter().find_map(|e| match &e.content {
        Content::Table(t) => Some(t),
        _ => None,
    });
    let tbl: &TableContent = tbl.expect("표");
    assert_eq!((tbl.rows.len(), tbl.columns.len()), (2, 2));
    assert!((tbl.columns[0] / tbl.columns[1] - 2.0).abs() < 0.01);
    assert_eq!(tbl.rows[0].cells[0].text, "항목");
    assert!(tbl.rows[0].cells[0].bold);
    assert_eq!(tbl.rows[0].cells[0].fill.as_deref(), Some("#1f4e79"));
    assert_eq!(tbl.rows[0].cells[1].align, TextAlign::Right);
    assert_eq!(tbl.rows[1].cells[0].col_span, 2);
    assert_eq!(tbl.font_size, 28.0);
    assert!(tbl.header_row && tbl.banded_rows);

    // 글 없는 개체 틀은 버린다
    assert!(
        !s.elements
            .iter()
            .any(|e| text_of(e).is_empty() && matches!(e.content, Content::Text(_)))
    );

    // 내보내기와 .sflow 저장·열기가 그대로 된다
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    assert!(out.contains("분기 보고 &amp; 계획"));
    let mut buf = Cursor::new(vec![]);
    sflow::save(&mut buf, &doc, &assets).unwrap();
    buf.set_position(0);
    let (back, _) = sflow::load(buf).unwrap();
    assert_eq!(back.slides.len(), 2);
}

#[test]
fn rejects_non_pptx() {
    assert!(pptx::import(b"not a zip").is_err());
    let mut out = Cursor::new(vec![]);
    let mut zip = zip::ZipWriter::new(&mut out);
    zip.start_file("hello.txt", zip::write::SimpleFileOptions::default()).unwrap();
    zip.write_all(b"hi").unwrap();
    zip.finish().unwrap();
    let err = pptx::import(&out.into_inner()).unwrap_err().to_string();
    assert!(err.contains("PowerPoint"), "{err}");
}

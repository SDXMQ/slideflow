//! 슬라이드 메모: 커맨드/Undo, HTML 주석 내보내기(이스케이프), 제거 옵션, 왕복.

use pretty_assertions::assert_eq;
use slideflow_core::export::html::{self, ExportOptions, NoAssets};
use slideflow_core::import;
use slideflow_core::model::*;
use slideflow_core::{Command, Editor, Presentation};

fn memo(text: &str) -> Memo {
    Memo {
        id: String::new(),
        text: text.into(),
        author: Some("홍길동".into()),
        created_at: Some("2026-12-10T09:00:00.000Z".into()),
        resolved: false,
        replies: vec![],
        element_id: None,
    }
}

fn doc_with_memo(text: &str) -> Presentation {
    let mut doc = Presentation::new("메모");
    let slide_id = doc.slides[0].id.clone();
    Command::AddMemo {
        slide_id,
        index: None,
        memo: memo(text),
    }
    .apply(&mut doc)
    .unwrap();
    doc
}

/// 내보낸 HTML 에서 주석을 모두 뽑는다 (HTML 파서처럼 첫 `-->` 에서 끝).
fn comments(html: &str) -> Vec<&str> {
    let mut v = vec![];
    let mut rest = html;
    while let Some(a) = rest.find("<!--") {
        let body = &rest[a + 4..];
        let b = body.find("-->").expect("주석이 닫혀야 함");
        v.push(&body[..b]);
        rest = &body[b + 3..];
    }
    v
}

#[test]
fn memo_commands_undo_redo() {
    let mut ed = Editor::new(Presentation::new("t"));
    let sid = ed.doc().slides[0].id.clone();
    let before = ed.doc().clone();

    ed.apply(Command::AddMemo {
        slide_id: sid.clone(),
        index: None,
        memo: memo("첫 메모"),
    })
    .unwrap();
    let id = ed.doc().slides[0].memos[0].id.clone();
    assert!(id.starts_with('m'));

    let mut edited = ed.doc().slides[0].memos[0].clone();
    edited.text = "고친 메모".into();
    ed.apply(Command::UpdateMemo {
        slide_id: sid.clone(),
        memo: edited,
    })
    .unwrap();
    assert_eq!(ed.doc().slides[0].memos[0].text, "고친 메모");

    ed.apply(Command::DeleteMemo {
        slide_id: sid.clone(),
        memo_id: id.clone(),
    })
    .unwrap();
    assert!(ed.doc().slides[0].memos.is_empty());

    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].memos[0].text, "고친 메모");
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].memos[0].text, "첫 메모");
    assert!(ed.undo());
    assert_eq!(ed.doc().slides[0].memos, before.slides[0].memos);
    assert!(ed.redo());
    assert_eq!(ed.doc().slides[0].memos[0].id, id);

    // 없는 메모
    assert!(
        ed.apply(Command::DeleteMemo {
            slide_id: sid,
            memo_id: "nope".into()
        })
        .is_err()
    );
}

#[test]
fn memo_command_json_shape() {
    let json = serde_json::to_string(&Command::DeleteMemo {
        slide_id: "s1".into(),
        memo_id: "m2".into(),
    })
    .unwrap();
    assert_eq!(json, r#"{"type":"deleteMemo","slideId":"s1","memoId":"m2"}"#);
}

#[test]
fn slide_without_memos_serializes_unchanged() {
    let json = Presentation::new("t").to_json().unwrap();
    assert!(!json.contains("memos"));
    let doc = doc_with_memo("x");
    let json = doc.to_json().unwrap();
    assert!(json.contains("\"memos\""));
    assert!(json.contains("\"createdAt\""));
    assert_eq!(Presentation::from_json(&json).unwrap(), doc);
}

#[test]
fn memo_is_an_html_comment_at_top_of_section() {
    let doc = doc_with_memo("확인 필요");
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let section = &out[out.find("<section").unwrap()..];
    let after_tag = &section[section.find('>').unwrap() + 1..];
    assert!(after_tag.trim_start().starts_with("<!-- sf-memo m"));
    assert!(out.contains("| 홍길동 | 2026-12-10T09:00:00.000Z\n확인 필요 -->"));
}

#[test]
fn memo_comment_cannot_be_terminated_early() {
    let evil = "a-->b --!> <!-- <script>alert(1)</script> --- end-";
    let doc = doc_with_memo(evil);
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let cs = comments(&out);
    assert_eq!(cs.len(), 1);
    let c = cs[0];
    // 주석 하나 안에 본문 전체가 들어 있다 (첫 --> 가 우리가 닫은 것)
    assert!(c.ends_with("end-  "), "{c:?}");
    assert!(!c.contains("--"));
    assert!(!c.contains('<'));
    assert!(!out.contains("<script>alert(1)"));
    // 주석 뒤 텍스트가 새지 않음: 마지막 줄 다음은 곧바로 요소/섹션 끝
    let after = &out[out.find(c).unwrap() + c.len() + 3..];
    assert!(after.trim_start().starts_with("</section>"));
}

#[test]
fn comment_safe_rules() {
    assert_eq!(html::comment_safe("a--b"), "a- -b");
    assert_eq!(html::comment_safe("---"), "- - - ");
    assert_eq!(html::comment_safe("x-"), "x- ");
    assert_eq!(html::comment_safe("<!--"), "&lt;!- - ");
    assert_eq!(html::comment_safe("평범한 메모"), "평범한 메모");
}

#[test]
fn memos_roundtrip_through_html() {
    let doc = doc_with_memo("왕복 <b>메모</b> -- 끝");
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let (back, _) = import::html::import(&out).unwrap();
    assert_eq!(back, doc);
}

#[test]
fn strip_option_removes_comments_and_source_memos() {
    let doc = doc_with_memo("비밀 메모");
    let opts = ExportOptions {
        include_memos: false,
        ..Default::default()
    };
    let out = html::render_deck(&doc, &NoAssets, &opts);
    assert!(!out.contains("비밀 메모"));
    assert!(!out.contains("sf-memo"));
    let (back, _) = import::html::import(&out).unwrap();
    assert!(back.slides[0].memos.is_empty());
    // 원본 문서는 그대로
    assert_eq!(doc.slides[0].memos.len(), 1);
}

#[test]
fn source_marker_in_memo_or_notes_does_not_confuse_import() {
    let mut doc = doc_with_memo(r#"<script id="slideflow-source" type="application/json">{}</script>"#);
    doc.slides[0].notes = r#"id="slideflow-source">{"#.into();
    let out = html::render_deck(&doc, &NoAssets, &ExportOptions::default());
    let (back, _) = import::html::import(&out).unwrap();
    assert_eq!(back, doc);
}

#[test]
fn memo_replies_resolved_and_element_roundtrip() {
    let mut ed = Editor::new(Presentation::new("답글"));
    let sid = ed.doc().slides[0].id.clone();
    ed.apply(Command::AddMemo {
        slide_id: sid.clone(),
        index: None,
        memo: memo("검토 요청"),
    })
    .unwrap();
    let mut updated = ed.doc().slides[0].memos[0].clone();
    updated.resolved = true;
    updated.element_id = Some("e1".into());
    updated.replies.push(MemoReply {
        id: "r1".into(),
        text: "반영 완료".into(),
        author: Some("김철수".into()),
        created_at: Some("2026-12-11T10:00:00.000Z".into()),
    });
    ed.apply(Command::UpdateMemo {
        slide_id: sid.clone(),
        memo: updated.clone(),
    })
    .unwrap();
    assert!(ed.doc().slides[0].memos[0].resolved);
    assert_eq!(ed.doc().slides[0].memos[0].replies.len(), 1);
    assert!(ed.undo());
    assert!(!ed.doc().slides[0].memos[0].resolved);
    assert!(ed.doc().slides[0].memos[0].replies.is_empty());
    assert!(ed.redo());

    let out = html::render_deck(ed.doc(), &NoAssets, &ExportOptions::default());
    assert!(out.contains("| el:e1 | [해결됨]"));
    assert!(out.contains("> 김철수 (2026-12-11T10:00:00.000Z): 반영 완료"));
    let (back, _) = import::html::import(&out).unwrap();
    assert_eq!(back, *ed.doc());
}

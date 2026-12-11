//! 구역: 슬라이드 묶음 설정·되돌리기·검사, 저장 형식.

use slideflow_core::model::*;
use slideflow_core::{Command, sample};

fn sec(id: &str, name: &str, first: &str) -> Section {
    Section {
        id: id.into(),
        name: name.into(),
        first: first.into(),
    }
}

#[test]
fn set_sections_and_undo() {
    let mut doc = sample::demo();
    assert!(doc.slides.len() >= 2);
    let (a, b) = (doc.slides[0].id.clone(), doc.slides[1].id.clone());
    let inv = Command::SetSections {
        sections: vec![sec("s1", "기본 구역", &a), sec("s2", "본문", &b)],
    }
    .apply(&mut doc)
    .unwrap();
    assert_eq!(doc.sections.len(), 2);

    // 저장 형식: sections 배열, 다시 읽어도 같다
    let json = serde_json::to_string(&doc).unwrap();
    assert!(json.contains("\"sections\":[{\"id\":\"s1\",\"name\":\"기본 구역\""));
    let back: Presentation = serde_json::from_str(&json).unwrap();
    assert_eq!(back.sections, doc.sections);

    inv.apply(&mut doc).unwrap();
    assert!(doc.sections.is_empty());
    assert!(!serde_json::to_string(&doc).unwrap().contains("sections"));
}

#[test]
fn set_sections_rejects_bad_input() {
    let mut doc = sample::demo();
    let a = doc.slides[0].id.clone();
    let bad = [
        vec![sec("s1", "  ", &a)],
        vec![sec("", "이름", &a)],
        vec![sec("s1", "가", &a), sec("s1", "나", &doc.slides[1].id.clone())],
        vec![sec("s1", "가", &a), sec("s2", "나", &a)],
        vec![sec("s1", "가", "없는-슬라이드")],
        vec![sec("s1", &"가".repeat(SECTION_NAME_MAX + 1), &a)],
    ];
    for sections in bad {
        assert!(Command::SetSections { sections }.apply(&mut doc).is_err());
    }
    assert!(doc.sections.is_empty());
}

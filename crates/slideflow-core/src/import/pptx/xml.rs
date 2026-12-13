//! OOXML 용 경량 XML 파서 및 노드 조회 도우미.

use crate::{Error, Result};

// ───────────────────────── 아주 작은 XML 읽기 ─────────────────────────

#[derive(Debug, Default)]
pub(super) struct Node {
    pub(super) name: String,
    pub(super) attrs: Vec<(String, String)>,
    pub(super) children: Vec<Node>,
    /// 바로 아래 글자 (자식 요소 글자는 포함하지 않음)
    pub(super) text: String,
}

pub(super) fn local(name: &str) -> &str {
    name.rsplit_once(':').map_or(name, |(_, l)| l)
}

impl Node {
    pub(super) fn is(&self, local_name: &str) -> bool {
        local(&self.name) == local_name
    }

    /// 속성. `r:id` 처럼 접두어가 붙은 이름은 접두어가 달라도 이름이 같으면 찾는다.
    pub(super) fn attr(&self, name: &str) -> Option<&str> {
        if let Some(v) = self.attrs.iter().find(|(k, _)| k == name) {
            return Some(&v.1);
        }
        let (_, l) = name.split_once(':')?;
        self.attrs
            .iter()
            .find(|(k, _)| k.contains(':') && local(k) == l)
            .map(|(_, v)| v.as_str())
    }

    pub(super) fn num(&self, name: &str) -> Option<f32> {
        self.attr(name).and_then(|v| v.trim().parse::<f64>().ok()).map(|v| v as f32)
    }

    pub(super) fn flag(&self, name: &str) -> Option<bool> {
        self.attr(name).map(|v| matches!(v, "1" | "true" | "on"))
    }

    pub(super) fn child(&self, local_name: &str) -> Option<&Node> {
        self.children.iter().find(|c| c.is(local_name))
    }

    pub(super) fn children<'s>(&'s self, local_name: &'s str) -> impl Iterator<Item = &'s Node> + 's {
        self.children.iter().filter(move |c| c.is(local_name))
    }

    pub(super) fn path(&self, names: &[&str]) -> Option<&Node> {
        names.iter().try_fold(self, |n, name| n.child(name))
    }

    /// 깊이 우선으로 처음 찾은 요소.
    pub(super) fn find(&self, local_name: &str) -> Option<&Node> {
        if self.is(local_name) {
            return Some(self);
        }
        self.children.iter().find_map(|c| c.find(local_name))
    }

    /// 모든 하위 글자 (`a:t` 등).
    pub(super) fn all_text(&self) -> String {
        let mut s = self.text.clone();
        for c in &self.children {
            s.push_str(&c.all_text());
        }
        s
    }
}

pub(super) fn parse_xml(src: &str) -> Result<Node> {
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

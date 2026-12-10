//! LaTeX 수식(자주 쓰는 부분) → MathML Core.
//!
//! 브라우저가 MathML 을 직접 그리므로 내보낸 HTML 에 수식 런타임이 필요 없다.
//! 지원: 분수·근호·첨자·큰 연산자·함수 이름·그리스 문자·기호·악센트·괄호 크기(`\left`/`\right`)·
//! 행렬과 cases·aligned 환경·`\text`·`\mathbf`/`\mathbb`/`\mathcal`·`\color`·간격.
//! 모르는 명령은 빨간 글자로 그대로 보여 준다 (수식 전체가 깨지지 않게).

use std::fmt::Write as _;

/// 입력 길이 한도 (문자).
pub const MAX_LATEX: usize = 4000;

/// LaTeX 를 `<math display="block">…</math>` 로 바꾼다.
pub fn to_mathml(latex: &str) -> String {
    let src: String = latex.chars().take(MAX_LATEX).collect();
    let mut p = Parser {
        s: src.chars().collect(),
        i: 0,
        depth: 0,
    };
    let body = p.seq(Stop::Eof);
    format!(
        "<math display=\"block\"><semantics><mrow>{}</mrow><annotation encoding=\"application/x-tex\">{}</annotation></semantics></math>",
        body.join(""),
        esc(latex)
    )
}

#[derive(Clone, Copy, PartialEq)]
enum Stop {
    Eof,
    Brace,
    Right,
    Cell,
}

#[derive(Clone, Copy, PartialEq)]
enum Kind {
    Normal,
    /// ∑ 처럼 첨자가 위아래로 가는 연산자
    BigOp,
    /// lim·max 처럼 아래 첨자가 밑으로 가는 함수
    LimFn,
}

struct Parser {
    s: Vec<char>,
    i: usize,
    depth: usize,
}

fn esc(s: &str) -> String {
    let mut o = String::with_capacity(s.len());
    for c in s.chars() {
        match c {
            '&' => o.push_str("&amp;"),
            '<' => o.push_str("&lt;"),
            '>' => o.push_str("&gt;"),
            '"' => o.push_str("&quot;"),
            _ => o.push(c),
        }
    }
    o
}

fn mo(s: &str) -> String {
    format!("<mo>{}</mo>", esc(s))
}

fn mi(s: &str) -> String {
    format!("<mi>{}</mi>", esc(s))
}

fn mi_upright(s: &str) -> String {
    if s.chars().count() == 1 {
        format!("<mi mathvariant=\"normal\">{}</mi>", esc(s))
    } else {
        mi(s)
    }
}

fn unknown(s: &str) -> String {
    format!("<mtext style=\"color:#dc2626\">{}</mtext>", esc(s))
}

impl Parser {
    fn peek(&self) -> Option<char> {
        self.s.get(self.i).copied()
    }

    fn skip_ws(&mut self) {
        while self.peek().is_some_and(char::is_whitespace) {
            self.i += 1;
        }
    }

    /// `\` 다음 명령 이름 (글자들, 또는 기호 하나).
    fn command(&mut self) -> String {
        self.i += 1; // '\'
        let start = self.i;
        while self.peek().is_some_and(|c| c.is_ascii_alphabetic()) {
            self.i += 1;
        }
        if self.i == start {
            if let Some(c) = self.peek() {
                self.i += 1;
                return c.to_string();
            }
            return String::new();
        }
        self.s[start..self.i].iter().collect()
    }

    fn looking_at_cmd(&self, name: &str) -> bool {
        if self.peek() != Some('\\') {
            return false;
        }
        let n: Vec<char> = name.chars().collect();
        let end = self.i + 1 + n.len();
        end <= self.s.len() && self.s[self.i + 1..end] == n[..] && !self.s.get(end).is_some_and(|c| c.is_ascii_alphabetic())
    }

    /// 중괄호 안 원문 그대로 (`\text{…}`, 환경 이름 등).
    fn raw_group(&mut self) -> String {
        self.skip_ws();
        if self.peek() != Some('{') {
            return self
                .peek()
                .map(|c| {
                    self.i += 1;
                    c.to_string()
                })
                .unwrap_or_default();
        }
        self.i += 1;
        let mut level = 1;
        let start = self.i;
        while let Some(c) = self.peek() {
            match c {
                '{' => level += 1,
                '}' => {
                    level -= 1;
                    if level == 0 {
                        let s: String = self.s[start..self.i].iter().collect();
                        self.i += 1;
                        return s;
                    }
                }
                '\\' => self.i += 1,
                _ => {}
            }
            self.i += 1;
        }
        self.s[start..].iter().collect()
    }

    /// 선택 인수 `[…]`.
    fn optional(&mut self) -> Option<String> {
        self.skip_ws();
        if self.peek() != Some('[') {
            return None;
        }
        self.i += 1;
        let start = self.i;
        while let Some(c) = self.peek() {
            if c == ']' {
                let s: String = self.s[start..self.i].iter().collect();
                self.i += 1;
                return Some(s);
            }
            self.i += 1;
        }
        None
    }

    /// 인수 하나: `{…}` 묶음 또는 원자 하나.
    fn arg(&mut self) -> String {
        self.skip_ws();
        if self.peek() == Some('{') {
            self.i += 1;
            let inner = self.seq(Stop::Brace);
            if self.peek() == Some('}') {
                self.i += 1;
            }
            return wrap(inner);
        }
        self.atom().map(|(s, _)| s).unwrap_or_else(|| "<mrow></mrow>".into())
    }

    fn sub_parse(&mut self, src: &str) -> String {
        let mut p = Parser {
            s: src.chars().collect(),
            i: 0,
            depth: self.depth + 1,
        };
        wrap(p.seq(Stop::Eof))
    }

    /// 원자와 첨자를 이어 읽은 목록. `stop` 을 만나면 멈춘다 (소비하지 않음).
    fn seq(&mut self, stop: Stop) -> Vec<String> {
        let mut out = vec![];
        self.depth += 1;
        if self.depth > 60 {
            self.i = self.s.len();
            self.depth -= 1;
            return vec![unknown("…")];
        }
        loop {
            self.skip_ws();
            let Some(c) = self.peek() else { break };
            match c {
                '}' if stop == Stop::Brace => break,
                '}' => {
                    self.i += 1;
                    continue;
                }
                '&' if stop == Stop::Cell => break,
                '\\' if stop == Stop::Cell && (self.s.get(self.i + 1) == Some(&'\\') || self.looking_at_cmd("end")) => break,
                '\\' if stop == Stop::Right && self.looking_at_cmd("right") => break,
                '\\' if self.looking_at_cmd("displaystyle") => {
                    self.command();
                    let rest = self.seq(stop);
                    out.push(format!("<mstyle displaystyle=\"true\">{}</mstyle>", rest.join("")));
                    break;
                }
                _ => {}
            }
            let Some((base, kind)) = self.atom() else { continue };
            out.push(self.scripts(base, kind));
        }
        self.depth -= 1;
        out
    }

    fn scripts(&mut self, base: String, kind: Kind) -> String {
        let (mut sub, mut sup) = (None, None);
        loop {
            self.skip_ws();
            if self.looking_at_cmd("limits") || self.looking_at_cmd("nolimits") {
                self.command();
                continue;
            }
            match self.peek() {
                Some('_') if sub.is_none() => {
                    self.i += 1;
                    sub = Some(self.arg());
                }
                Some('^') if sup.is_none() => {
                    self.i += 1;
                    sup = Some(self.arg());
                }
                Some('\'') if sup.is_none() => {
                    let mut primes = String::new();
                    while self.peek() == Some('\'') {
                        self.i += 1;
                        primes.push('′');
                    }
                    sup = Some(mo(&primes));
                }
                _ => break,
            }
        }
        let under = kind != Kind::Normal;
        match (sub, sup) {
            (None, None) => base,
            (Some(b), None) if under => format!("<munder>{base}{b}</munder>"),
            (None, Some(t)) if under => format!("<mover>{base}{t}</mover>"),
            (Some(b), Some(t)) if under => format!("<munderover>{base}{b}{t}</munderover>"),
            (Some(b), None) => format!("<msub>{base}{b}</msub>"),
            (None, Some(t)) => format!("<msup>{base}{t}</msup>"),
            (Some(b), Some(t)) => format!("<msubsup>{base}{b}{t}</msubsup>"),
        }
    }

    fn atom(&mut self) -> Option<(String, Kind)> {
        self.skip_ws();
        let c = self.peek()?;
        let normal = |s: String| Some((s, Kind::Normal));
        match c {
            '{' => {
                self.i += 1;
                let inner = self.seq(Stop::Brace);
                if self.peek() == Some('}') {
                    self.i += 1;
                }
                normal(wrap(inner))
            }
            '\\' => self.control(),
            '0'..='9' | '.' => {
                let start = self.i;
                while self.peek().is_some_and(|c| c.is_ascii_digit() || c == '.') {
                    self.i += 1;
                }
                let n: String = self.s[start..self.i].iter().collect();
                if n == "." {
                    return normal(mo("."));
                }
                normal(format!("<mn>{}</mn>", esc(&n)))
            }
            '^' | '_' => {
                // 앞에 원자 없는 첨자: 빈 바탕에 붙인다
                Some((self.scripts("<mrow></mrow>".into(), Kind::Normal), Kind::Normal))
            }
            '&' => {
                self.i += 1;
                None
            }
            '~' => {
                self.i += 1;
                normal("<mspace width=\"0.278em\"></mspace>".into())
            }
            _ => {
                self.i += 1;
                if c.is_ascii_alphabetic() || ('\u{3b1}'..='\u{3c9}').contains(&c) || ('\u{391}'..='\u{3a9}').contains(&c) {
                    normal(mi(&c.to_string()))
                } else if "([{".contains(c) {
                    // 보통 괄호는 늘이지 않고 앞뒤 간격 없이 (늘이려면 \left … \right)
                    normal(format!("<mo stretchy=\"false\" form=\"prefix\">{c}</mo>"))
                } else if ")]}".contains(c) {
                    normal(format!("<mo stretchy=\"false\" form=\"postfix\">{c}</mo>"))
                } else if c == '|' {
                    normal("<mo stretchy=\"false\">|</mo>".into())
                } else if c == '\'' {
                    normal(mo("′"))
                } else if c == '-' {
                    normal(mo("−"))
                } else if c == '*' {
                    normal(mo("∗"))
                } else if c.is_ascii_punctuation() || "±×÷≤≥≠≈∞→←∈∑∫".contains(c) {
                    normal(mo(&c.to_string()))
                } else {
                    normal(format!("<mtext>{}</mtext>", esc(&c.to_string())))
                }
            }
        }
    }

    fn control(&mut self) -> Option<(String, Kind)> {
        let name = self.command();
        let normal = |s: String| Some((s, Kind::Normal));
        if let Some(sym) = greek(&name) {
            return normal(if name.chars().next().is_some_and(|c| c.is_ascii_uppercase()) {
                mi_upright(sym)
            } else {
                mi(sym)
            });
        }
        if let Some(sym) = big_op(&name) {
            return Some((format!("<mo largeop=\"true\" movablelimits=\"true\">{sym}</mo>"), Kind::BigOp));
        }
        if let Some(sym) = integral(&name) {
            return normal(format!("<mo largeop=\"true\">{sym}</mo>"));
        }
        if FUNCS.contains(&name.as_str()) {
            let k = if LIM_FUNCS.contains(&name.as_str()) {
                Kind::LimFn
            } else {
                Kind::Normal
            };
            return Some((format!("{}<mo rspace=\"0.167em\">&#x2061;</mo>", mi(&name)), k)).map(|(s, k)| {
                // 함수 적용 기호는 첨자 바깥에 두어야 하므로 lim 류는 이름만 바탕으로
                if k == Kind::LimFn { (mi(&name), k) } else { (s, k) }
            });
        }
        if let Some((sym, is_ident)) = symbol(&name) {
            return normal(if !is_ident {
                mo(sym)
            } else if sym == "∇" {
                mi_upright(sym)
            } else {
                mi(sym)
            });
        }
        match name.as_str() {
            "frac" | "dfrac" | "tfrac" | "cfrac" => {
                let a = self.arg();
                let b = self.arg();
                let f = format!("<mfrac>{a}{b}</mfrac>");
                normal(if name == "dfrac" {
                    format!("<mstyle displaystyle=\"true\">{f}</mstyle>")
                } else if name == "tfrac" {
                    format!("<mstyle displaystyle=\"false\">{f}</mstyle>")
                } else {
                    f
                })
            }
            "binom" => {
                let a = self.arg();
                let b = self.arg();
                normal(format!(
                    "<mrow><mo>(</mo><mfrac linethickness=\"0\">{a}{b}</mfrac><mo>)</mo></mrow>"
                ))
            }
            "sqrt" => {
                let idx = self.optional();
                let x = self.arg();
                normal(match idx {
                    Some(n) => format!("<mroot>{x}{}</mroot>", self.sub_parse(&n)),
                    None => format!("<msqrt>{x}</msqrt>"),
                })
            }
            "text" | "textrm" | "textnormal" | "mbox" | "textbf" | "textit" => {
                let t = self.raw_group();
                let style = match name.as_str() {
                    "textbf" => " style=\"font-weight:700\"",
                    "textit" => " style=\"font-style:italic\"",
                    _ => "",
                };
                normal(format!("<mtext{style}>{}</mtext>", esc(&t.replace('~', "\u{a0}"))))
            }
            "operatorname" => {
                let t = self.raw_group();
                normal(format!("{}<mo rspace=\"0.167em\">&#x2061;</mo>", mi(t.trim())))
            }
            "mathrm" | "mathup" => {
                let t = self.raw_group();
                normal(styled_letters(&t, Variant::Upright))
            }
            "mathbf" | "boldsymbol" | "bm" => {
                let t = self.raw_group();
                normal(styled_letters(
                    &t,
                    if name == "mathbf" { Variant::Bold } else { Variant::BoldItalic },
                ))
            }
            "mathbb" => {
                let t = self.raw_group();
                normal(styled_letters(&t, Variant::DoubleStruck))
            }
            "mathcal" | "mathscr" => {
                let t = self.raw_group();
                normal(styled_letters(&t, Variant::Script))
            }
            "mathit" => {
                let t = self.raw_group();
                normal(styled_letters(&t, Variant::Italic))
            }
            "hat" | "widehat" | "bar" | "overline" | "vec" | "overrightarrow" | "dot" | "ddot" | "tilde" | "widetilde" | "check"
            | "breve" | "acute" | "grave" | "overleftarrow" | "overbrace" => {
                let x = self.arg();
                let (acc, stretch) = match name.as_str() {
                    "hat" => ("ˆ", false),
                    "widehat" => ("ˆ", true),
                    "bar" => ("¯", false),
                    "overline" => ("‾", true),
                    "vec" => ("→", false),
                    "overrightarrow" => ("→", true),
                    "overleftarrow" => ("←", true),
                    "dot" => ("˙", false),
                    "ddot" => ("¨", false),
                    "tilde" => ("˜", false),
                    "widetilde" => ("˜", true),
                    "check" => ("ˇ", false),
                    "breve" => ("˘", false),
                    "acute" => ("´", false),
                    "grave" => ("`", false),
                    _ => ("⏞", true),
                };
                normal(format!(
                    "<mover accent=\"true\">{x}<mo stretchy=\"{stretch}\">{}</mo></mover>",
                    esc(acc)
                ))
            }
            "underline" | "underbrace" => {
                let x = self.arg();
                let acc = if name == "underline" { "_" } else { "⏟" };
                normal(format!("<munder accentunder=\"true\">{x}<mo stretchy=\"true\">{acc}</mo></munder>"))
            }
            "left" => {
                let open = self.delimiter();
                let inner = self.seq(Stop::Right);
                let close = if self.looking_at_cmd("right") {
                    self.command();
                    self.delimiter()
                } else {
                    String::new()
                };
                normal(format!("<mrow>{}{}{}</mrow>", fence(&open), inner.join(""), fence(&close)))
            }
            "right" => normal(String::new()),
            "big" | "Big" | "bigg" | "Bigg" | "bigl" | "bigr" | "Bigl" | "Bigr" | "biggl" | "biggr" => {
                let d = self.delimiter();
                let size = match name.trim_end_matches(['l', 'r']) {
                    "big" => "1.2em",
                    "Big" => "1.6em",
                    "bigg" => "2.05em",
                    _ => "2.5em",
                };
                normal(format!(
                    "<mo minsize=\"{size}\" maxsize=\"{size}\" stretchy=\"true\">{}</mo>",
                    esc(&d)
                ))
            }
            "begin" => {
                let env = self.raw_group();
                normal(self.environment(env.trim()))
            }
            "color" | "textcolor" => {
                let c = self.raw_group();
                let ok = c.len() <= 32 && c.chars().all(|ch| ch.is_ascii_alphanumeric() || ch == '#');
                let x = self.arg();
                normal(if ok { format!("<mrow style=\"color:{c}\">{x}</mrow>") } else { x })
            }
            "," | "thinspace" => normal("<mspace width=\"0.167em\"></mspace>".into()),
            ":" | ">" | "medspace" => normal("<mspace width=\"0.222em\"></mspace>".into()),
            ";" | "thickspace" => normal("<mspace width=\"0.278em\"></mspace>".into()),
            " " => normal("<mspace width=\"0.25em\"></mspace>".into()),
            "quad" => normal("<mspace width=\"1em\"></mspace>".into()),
            "qquad" => normal("<mspace width=\"2em\"></mspace>".into()),
            "!" | "negthinspace" => normal(String::new()),
            "\\" => normal(String::new()),
            "{" | "lbrace" => normal(mo("{")),
            "}" | "rbrace" => normal(mo("}")),
            "%" | "$" | "#" | "&" | "_" => normal(mo(&name)),
            "" => None,
            other => normal(unknown(&format!("\\{other}"))),
        }
    }

    /// `\left` 뒤 괄호 기호.
    fn delimiter(&mut self) -> String {
        self.skip_ws();
        match self.peek() {
            Some('\\') => {
                let n = self.command();
                match n.as_str() {
                    "{" | "lbrace" => "{".into(),
                    "}" | "rbrace" => "}".into(),
                    "|" | "Vert" => "‖".into(),
                    "vert" => "|".into(),
                    "langle" => "⟨".into(),
                    "rangle" => "⟩".into(),
                    "lfloor" => "⌊".into(),
                    "rfloor" => "⌋".into(),
                    "lceil" => "⌈".into(),
                    "rceil" => "⌉".into(),
                    _ => String::new(),
                }
            }
            Some('.') => {
                self.i += 1;
                String::new()
            }
            Some(c) => {
                self.i += 1;
                c.to_string()
            }
            None => String::new(),
        }
    }

    fn environment(&mut self, env: &str) -> String {
        if env == "array" {
            self.raw_group(); // 열 정렬 지정은 무시
        }
        let mut rows: Vec<Vec<String>> = vec![vec![]];
        loop {
            let cell = self.seq(Stop::Cell);
            rows.last_mut().expect("행 있음").push(wrap(cell));
            match self.peek() {
                Some('&') => {
                    self.i += 1;
                }
                Some('\\') if self.s.get(self.i + 1) == Some(&'\\') => {
                    self.i += 2;
                    self.optional();
                    rows.push(vec![]);
                }
                Some('\\') if self.looking_at_cmd("end") => {
                    self.command();
                    self.raw_group();
                    break;
                }
                _ => break,
            }
        }
        if rows.last().is_some_and(|r| r.len() == 1 && r[0] == "<mrow></mrow>") && rows.len() > 1 {
            rows.pop();
        }
        let (align, spacing) = match env {
            "cases" => (Some("left"), None),
            "aligned" | "align" | "align*" | "split" | "gathered" => (None, Some("0")),
            _ => (None, None),
        };
        let mut t = String::from("<mtable");
        if let Some(a) = align {
            let _ = write!(t, " columnalign=\"{a}\"");
        }
        if env.starts_with("align") || env == "aligned" || env == "split" {
            t.push_str(" columnalign=\"right left right left\"");
        }
        if let Some(s) = spacing {
            let _ = write!(t, " columnspacing=\"{s}\"");
        }
        t.push('>');
        for r in &rows {
            t.push_str("<mtr>");
            for c in r {
                let _ = write!(t, "<mtd>{c}</mtd>");
            }
            t.push_str("</mtr>");
        }
        t.push_str("</mtable>");
        let (l, r) = match env {
            "pmatrix" => ("(", ")"),
            "bmatrix" => ("[", "]"),
            "Bmatrix" => ("{", "}"),
            "vmatrix" => ("|", "|"),
            "Vmatrix" => ("‖", "‖"),
            "cases" => ("{", ""),
            _ => ("", ""),
        };
        if l.is_empty() && r.is_empty() {
            t
        } else {
            format!("<mrow>{}{t}{}</mrow>", fence(l), fence(r))
        }
    }
}

fn fence(d: &str) -> String {
    if d.is_empty() {
        String::new()
    } else {
        format!("<mo fence=\"true\" stretchy=\"true\">{}</mo>", esc(d))
    }
}

fn wrap(items: Vec<String>) -> String {
    if items.len() == 1 {
        items.into_iter().next().unwrap_or_default()
    } else {
        format!("<mrow>{}</mrow>", items.join(""))
    }
}

#[derive(Clone, Copy)]
enum Variant {
    Upright,
    Italic,
    Bold,
    BoldItalic,
    DoubleStruck,
    Script,
}

/// 글자 모양 바꾸기. MathML Core 는 mathvariant 를 거의 지원하지 않으므로
/// 유니코드 수학 문자(𝐀, ℝ, 𝒜 …)로 직접 바꾼다.
fn styled_letters(src: &str, v: Variant) -> String {
    let mut out = String::new();
    for c in src.chars() {
        if c.is_whitespace() {
            continue;
        }
        let mapped = map_letter(c, v);
        let s = mapped.to_string();
        if c.is_ascii_digit() {
            let _ = write!(out, "<mn>{}</mn>", esc(&s));
        } else if c.is_ascii_alphabetic() {
            out.push_str(&mi_upright(&s));
        } else {
            out.push_str(&mo(&s));
        }
    }
    if out.matches("<m").count() > 1 {
        format!("<mrow>{out}</mrow>")
    } else {
        out
    }
}

fn map_letter(c: char, v: Variant) -> char {
    let offset = |upper: u32, lower: u32, digit: Option<u32>| -> char {
        let code = if c.is_ascii_uppercase() {
            upper + (c as u32 - 'A' as u32)
        } else if c.is_ascii_lowercase() {
            lower + (c as u32 - 'a' as u32)
        } else if let (true, Some(d)) = (c.is_ascii_digit(), digit) {
            d + (c as u32 - '0' as u32)
        } else {
            return c;
        };
        char::from_u32(code).unwrap_or(c)
    };
    match v {
        Variant::Upright => c,
        Variant::Italic => match c {
            'h' => 'ℎ',
            _ => offset(0x1D434, 0x1D44E, None),
        },
        Variant::Bold => offset(0x1D400, 0x1D41A, Some(0x1D7CE)),
        Variant::BoldItalic => offset(0x1D468, 0x1D482, Some(0x1D7CE)),
        Variant::DoubleStruck => match c {
            'C' => 'ℂ',
            'H' => 'ℍ',
            'N' => 'ℕ',
            'P' => 'ℙ',
            'Q' => 'ℚ',
            'R' => 'ℝ',
            'Z' => 'ℤ',
            _ => offset(0x1D538, 0x1D552, Some(0x1D7D8)),
        },
        Variant::Script => match c {
            'B' => 'ℬ',
            'E' => 'ℰ',
            'F' => 'ℱ',
            'H' => 'ℋ',
            'I' => 'ℐ',
            'L' => 'ℒ',
            'M' => 'ℳ',
            'R' => 'ℛ',
            'e' => 'ℯ',
            'g' => 'ℊ',
            'o' => 'ℴ',
            _ => offset(0x1D49C, 0x1D4B6, None),
        },
    }
}

const FUNCS: &[&str] = &[
    "sin", "cos", "tan", "cot", "sec", "csc", "arcsin", "arccos", "arctan", "sinh", "cosh", "tanh", "coth", "log", "ln", "lg", "exp",
    "lim", "liminf", "limsup", "max", "min", "sup", "inf", "det", "gcd", "deg", "arg", "dim", "ker", "hom", "Pr",
];
const LIM_FUNCS: &[&str] = &["lim", "liminf", "limsup", "max", "min", "sup", "inf", "det", "gcd", "Pr"];

fn greek(name: &str) -> Option<&'static str> {
    Some(match name {
        "alpha" => "α",
        "beta" => "β",
        "gamma" => "γ",
        "delta" => "δ",
        "epsilon" => "ϵ",
        "varepsilon" => "ε",
        "zeta" => "ζ",
        "eta" => "η",
        "theta" => "θ",
        "vartheta" => "ϑ",
        "iota" => "ι",
        "kappa" => "κ",
        "lambda" => "λ",
        "mu" => "μ",
        "nu" => "ν",
        "xi" => "ξ",
        "omicron" => "ο",
        "pi" => "π",
        "varpi" => "ϖ",
        "rho" => "ρ",
        "varrho" => "ϱ",
        "sigma" => "σ",
        "varsigma" => "ς",
        "tau" => "τ",
        "upsilon" => "υ",
        "phi" => "ϕ",
        "varphi" => "φ",
        "chi" => "χ",
        "psi" => "ψ",
        "omega" => "ω",
        "Gamma" => "Γ",
        "Delta" => "Δ",
        "Theta" => "Θ",
        "Lambda" => "Λ",
        "Xi" => "Ξ",
        "Pi" => "Π",
        "Sigma" => "Σ",
        "Upsilon" => "Υ",
        "Phi" => "Φ",
        "Psi" => "Ψ",
        "Omega" => "Ω",
        _ => return None,
    })
}

fn big_op(name: &str) -> Option<&'static str> {
    Some(match name {
        "sum" => "∑",
        "prod" => "∏",
        "coprod" => "∐",
        "bigcup" => "⋃",
        "bigcap" => "⋂",
        "bigoplus" => "⨁",
        "bigotimes" => "⨂",
        "bigvee" => "⋁",
        "bigwedge" => "⋀",
        _ => return None,
    })
}

fn integral(name: &str) -> Option<&'static str> {
    Some(match name {
        "int" => "∫",
        "iint" => "∬",
        "iiint" => "∭",
        "oint" => "∮",
        _ => return None,
    })
}

/// (기호, 식별자인지). 식별자(∞, ∂ …)는 `<mi>`, 나머지는 `<mo>`.
fn symbol(name: &str) -> Option<(&'static str, bool)> {
    let op = |s| Some((s, false));
    let id = |s| Some((s, true));
    match name {
        "times" => op("×"),
        "cdot" => op("⋅"),
        "div" => op("÷"),
        "pm" => op("±"),
        "mp" => op("∓"),
        "ast" => op("∗"),
        "star" => op("⋆"),
        "circ" => op("∘"),
        "bullet" => op("∙"),
        "oplus" => op("⊕"),
        "ominus" => op("⊖"),
        "otimes" => op("⊗"),
        "odot" => op("⊙"),
        "le" | "leq" => op("≤"),
        "ge" | "geq" => op("≥"),
        "leqslant" => op("⩽"),
        "geqslant" => op("⩾"),
        "ne" | "neq" => op("≠"),
        "ll" => op("≪"),
        "gg" => op("≫"),
        "approx" => op("≈"),
        "equiv" => op("≡"),
        "sim" => op("∼"),
        "simeq" => op("≃"),
        "cong" => op("≅"),
        "propto" => op("∝"),
        "doteq" => op("≐"),
        "in" => op("∈"),
        "notin" => op("∉"),
        "ni" => op("∋"),
        "subset" => op("⊂"),
        "subseteq" => op("⊆"),
        "supset" => op("⊃"),
        "supseteq" => op("⊇"),
        "cup" => op("∪"),
        "cap" => op("∩"),
        "setminus" => op("∖"),
        "forall" => op("∀"),
        "exists" => op("∃"),
        "nexists" => op("∄"),
        "neg" | "lnot" => op("¬"),
        "land" | "wedge" => op("∧"),
        "lor" | "vee" => op("∨"),
        "to" | "rightarrow" => op("→"),
        "gets" | "leftarrow" => op("←"),
        "Rightarrow" => op("⇒"),
        "Leftarrow" => op("⇐"),
        "leftrightarrow" => op("↔"),
        "Leftrightarrow" => op("⇔"),
        "longrightarrow" => op("⟶"),
        "Longrightarrow" | "implies" => op("⟹"),
        "Longleftrightarrow" | "iff" => op("⟺"),
        "mapsto" => op("↦"),
        "uparrow" => op("↑"),
        "downarrow" => op("↓"),
        "cdots" => op("⋯"),
        "ldots" | "dots" => op("…"),
        "vdots" => op("⋮"),
        "ddots" => op("⋱"),
        "perp" => op("⊥"),
        "parallel" => op("∥"),
        "mid" => op("∣"),
        "angle" => op("∠"),
        "triangle" => op("△"),
        "langle" => op("⟨"),
        "rangle" => op("⟩"),
        "lfloor" => op("⌊"),
        "rfloor" => op("⌋"),
        "lceil" => op("⌈"),
        "rceil" => op("⌉"),
        "|" | "Vert" => op("‖"),
        "vert" => op("|"),
        "colon" => op(":"),
        "prime" => op("′"),
        "therefore" => op("∴"),
        "because" => op("∵"),
        "infty" => id("∞"),
        "partial" => id("∂"),
        "nabla" => id("∇"),
        "emptyset" | "varnothing" => id("∅"),
        "hbar" => id("ℏ"),
        "ell" => id("ℓ"),
        "Re" => id("ℜ"),
        "Im" => id("ℑ"),
        "aleph" => id("ℵ"),
        "degree" => id("°"),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn body(s: &str) -> String {
        let m = to_mathml(s);
        let start = m.find("<mrow>").unwrap();
        let end = m.find("<annotation").unwrap();
        m[start..end].to_string()
    }

    #[test]
    fn quadratic_formula() {
        let b = body(r"x = \frac{-b \pm \sqrt{b^2 - 4ac}}{2a}");
        assert!(b.contains("<mfrac>"), "{b}");
        assert!(b.contains("<msqrt>"), "{b}");
        assert!(b.contains("<msup><mi>b</mi><mn>2</mn></msup>"), "{b}");
        assert!(b.contains("<mo>±</mo>"), "{b}");
    }

    #[test]
    fn big_operators_and_functions() {
        let b = body(r"\sum_{i=1}^{n} i^2 + \int_0^\infty e^{-x}\,dx + \lim_{x \to 0} \frac{\sin x}{x}");
        assert!(b.contains("<munderover><mo largeop=\"true\" movablelimits=\"true\">∑</mo>"), "{b}");
        assert!(
            b.contains("<msubsup><mo largeop=\"true\">∫</mo><mn>0</mn><mi>∞</mi></msubsup>"),
            "{b}"
        );
        assert!(b.contains("<munder><mi>lim</mi>"), "{b}");
        assert!(b.contains("<mi>sin</mi><mo rspace=\"0.167em\">&#x2061;</mo>"), "{b}");
    }

    #[test]
    fn matrices_fences_and_fonts() {
        let b = body(r"\begin{pmatrix} 1 & 2 \\ 3 & 4 \end{pmatrix} \left( \frac{a}{b} \right] \mathbb{R} \mathbf{v} \text{if } x");
        assert_eq!(b.matches("<mtr>").count(), 2, "{b}");
        assert_eq!(b.matches("<mtd>").count(), 4, "{b}");
        assert!(b.contains("<mo fence=\"true\" stretchy=\"true\">(</mo>"), "{b}");
        assert!(b.contains("<mo fence=\"true\" stretchy=\"true\">]</mo>"), "{b}");
        assert!(b.contains("ℝ") && b.contains("𝐯"), "{b}");
        assert!(b.contains("<mtext>if </mtext>"), "{b}");
        let c = body(r"f(x) = \begin{cases} 1 & x > 0 \\ 0 & \text{otherwise} \end{cases}");
        assert!(c.contains("columnalign=\"left\""), "{c}");
    }

    #[test]
    fn hostile_input_is_escaped_and_bounded() {
        let m = to_mathml("<script>alert(1)</script> \\unknowncmd \\text{\"<b>\"}");
        assert!(!m.contains("<script"), "{m}");
        assert!(!m.contains("<b>"), "{m}");
        assert!(m.contains("\\unknowncmd"), "{m}");
        // 깊은 중첩·닫히지 않은 괄호도 끝난다
        let deep = "{".repeat(500) + "x";
        assert!(to_mathml(&deep).ends_with("</math>"));
        assert!(to_mathml(r"\frac{").ends_with("</math>"));
        assert!(to_mathml(r"\left( x").ends_with("</math>"));
        assert!(to_mathml(r"\begin{matrix} a & b").ends_with("</math>"));
    }
}

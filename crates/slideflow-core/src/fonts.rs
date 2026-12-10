//! 글꼴 파일 읽기(이름·굵기·임베딩 허용)와 내보내기용 서브셋 WOFF2.
//!
//! - 가져온 TTF/OTF 와 PC 에 설치된 글꼴을 내보낸 HTML 에 넣을 때 문서에 쓰인 글자만 남겨(서브셋)
//!   WOFF2 로 압축한다 (순수 Rust: fontcull/klippa + ttf2woff2).
//! - OS/2 `fsType` 이 임베딩을 막는 글꼴(제한된 라이선스)은 넣지 않는다. 화면에서는 대체 글꼴로 보인다.

use std::collections::HashSet;

/// 글꼴 파일 한 개의 정보.
#[derive(Debug, Clone, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "camelCase")]
pub struct FontInfo {
    /// 패밀리 이름 (가능하면 한국어 이름, 없으면 영어 이름)
    pub family: String,
    /// 영어 패밀리 이름 (CSS 에서 같은 글꼴을 찾을 때)
    pub family_en: String,
    pub weight: u16,
    pub italic: bool,
    /// OS/2 fsType
    pub fs_type: u16,
}

impl FontInfo {
    /// 내보낸 파일에 넣어도 되는지. 0x0002(제한된 라이선스)만 막는다.
    /// 0x0200(비트맵만)은 윤곽선 글꼴에서 의미가 없어 막지 않는다.
    pub fn embeddable(&self) -> bool {
        self.fs_type & 0x000f != 0x0002
    }

    /// 0x0100: 서브셋 금지 → 통째로 넣는다.
    pub fn subsettable(&self) -> bool {
        self.fs_type & 0x0100 == 0
    }
}

fn u16_at(b: &[u8], o: usize) -> Option<u16> {
    Some(u16::from_be_bytes([*b.get(o)?, *b.get(o + 1)?]))
}

fn u32_at(b: &[u8], o: usize) -> Option<u32> {
    Some(u32::from_be_bytes([*b.get(o)?, *b.get(o + 1)?, *b.get(o + 2)?, *b.get(o + 3)?]))
}

/// TrueType/OpenType 표 하나 (컬렉션 .ttc 는 첫 글꼴).
fn table<'a>(b: &'a [u8], tag: &[u8; 4]) -> Option<&'a [u8]> {
    let base = if b.get(0..4)? == b"ttcf" { u32_at(b, 12)? as usize } else { 0 };
    let n = u16_at(b, base + 4)? as usize;
    for i in 0..n {
        let rec = base + 12 + i * 16;
        if b.get(rec..rec + 4)? == tag {
            let off = u32_at(b, rec + 8)? as usize;
            let len = u32_at(b, rec + 12)? as usize;
            return b.get(off..off.checked_add(len)?);
        }
    }
    None
}

/// 글꼴 파일 정보. TTF·OTF·TTC 가 아니면 None.
pub fn font_info(bytes: &[u8]) -> Option<FontInfo> {
    let sig = bytes.get(0..4)?;
    if !matches!(sig, [0, 1, 0, 0] | b"OTTO" | b"true" | b"ttcf") {
        return None;
    }
    info_from_tables(table(bytes, b"name")?, table(bytes, b"OS/2"))
}

/// 파일에서 필요한 표(name·OS/2)만 읽어 정보를 얻는다 (PC 글꼴 목록: 큰 한글 글꼴도 통째로 읽지 않는다).
pub fn font_info_read<R: std::io::Read + std::io::Seek>(r: &mut R) -> Option<FontInfo> {
    use std::io::SeekFrom;
    let mut head = [0u8; 16];
    r.read_exact(&mut head).ok()?;
    let base = match &head[0..4] {
        b"ttcf" => u32_at(&head, 12)? as u64,
        [0, 1, 0, 0] | b"OTTO" | b"true" => 0,
        _ => return None,
    };
    r.seek(SeekFrom::Start(base)).ok()?;
    let mut off = [0u8; 12];
    r.read_exact(&mut off).ok()?;
    let n = u16_at(&off, 4)? as usize;
    let mut dir = vec![0u8; n.min(200) * 16];
    r.read_exact(&mut dir).ok()?;
    let mut read = |tag: &[u8; 4]| -> Option<Vec<u8>> {
        let rec = dir.as_chunks::<16>().0.iter().find(|c| &c[0..4] == tag)?;
        let (o, len) = (u32_at(rec, 8)? as u64, u32_at(rec, 12)? as usize);
        if len > 4 << 20 {
            return None;
        }
        r.seek(SeekFrom::Start(o)).ok()?;
        let mut v = vec![0u8; len];
        r.read_exact(&mut v).ok()?;
        Some(v)
    };
    let name = read(b"name")?;
    let os2 = read(b"OS/2");
    info_from_tables(&name, os2.as_deref())
}

fn info_from_tables(name: &[u8], os2: Option<&[u8]>) -> Option<FontInfo> {
    let count = u16_at(name, 2)? as usize;
    let strings = u16_at(name, 4)? as usize;
    // (우선순위, 이름). 16 = 대표 패밀리, 1 = 패밀리
    let mut best_ko: Option<(u8, String)> = None;
    let mut best_en: Option<(u8, String)> = None;
    for i in 0..count {
        let r = 6 + i * 12;
        let (platform, encoding, lang, id) = (u16_at(name, r)?, u16_at(name, r + 2)?, u16_at(name, r + 4)?, u16_at(name, r + 6)?);
        let rank = match id {
            16 => 2,
            1 => 1,
            _ => continue,
        };
        let (len, off) = (u16_at(name, r + 8)? as usize, u16_at(name, r + 10)? as usize);
        let raw = name.get(strings + off..strings + off + len)?;
        let text = if platform == 3 || platform == 0 {
            let units: Vec<u16> = raw.as_chunks::<2>().0.iter().map(|c| u16::from_be_bytes(*c)).collect();
            String::from_utf16_lossy(&units)
        } else if platform == 1 && encoding == 0 {
            raw.iter().map(|&c| c as char).collect()
        } else {
            continue;
        };
        let text = text.trim().to_string();
        if text.is_empty() {
            continue;
        }
        let korean = platform == 3 && lang == 0x0412;
        let english = (platform == 3 && lang == 0x0409) || platform == 1 || platform == 0;
        let slot = if korean {
            &mut best_ko
        } else if english {
            &mut best_en
        } else {
            continue;
        };
        if slot.as_ref().is_none_or(|(r0, _)| rank > *r0) {
            *slot = Some((rank, text));
        }
    }
    let en = best_en.map(|x| x.1).or_else(|| best_ko.as_ref().map(|x| x.1.clone()))?;
    let family = best_ko.map(|x| x.1).unwrap_or_else(|| en.clone());
    let weight = os2.and_then(|t| u16_at(t, 4)).filter(|w| (1..=1000).contains(w)).unwrap_or(400);
    let fs_type = os2.and_then(|t| u16_at(t, 8)).unwrap_or(0);
    let italic = os2.and_then(|t| u16_at(t, 62)).map(|s| s & 1 == 1).unwrap_or(false);
    Some(FontInfo {
        family,
        family_en: en,
        weight,
        italic,
        fs_type,
    })
}

/// 내보내기용 WOFF2. `chars` 글자만 남긴다 (서브셋 금지 글꼴이나 서브셋이 실패하면 통째로).
/// 임베딩이 금지되었거나 읽을 수 없으면 None.
pub fn web_font(bytes: &[u8], chars: &HashSet<char>) -> Option<Vec<u8>> {
    let info = font_info(bytes)?;
    if !info.embeddable() {
        return None;
    }
    let sub = if info.subsettable() {
        fontcull::subset_font_data(bytes, chars, &[]).ok().filter(|s| has_cmap(s))
    } else {
        None
    };
    let ttf = sub.as_deref().unwrap_or(bytes);
    ttf2woff2::encode(ttf, ttf2woff2::BrotliQuality::default())
        .or_else(|_| ttf2woff2::encode_no_transform(ttf, ttf2woff2::BrotliQuality::default()))
        .ok()
}

/// 서브셋 결과에 글자 → 글리프 표가 남았는지 (없으면 웹에서 쓸 수 없다)
fn has_cmap(ttf: &[u8]) -> bool {
    table(ttf, b"cmap").is_some_and(|t| t.len() > 4)
}

/// 서브셋에 늘 넣는 글자: 출력 가능한 ASCII 와 자주 쓰는 문장 부호.
pub fn base_chars() -> HashSet<char> {
    let mut s: HashSet<char> = (' '..='~').collect();
    s.extend("·…“”‘’–—•→←↑↓©®™°±×÷€₩".chars());
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 가장 작은 TTF: name·OS/2·cmap 표만 있는 머리 (글리프 없음)
    pub(crate) fn tiny_font(family: &str, fs_type: u16) -> Vec<u8> {
        let utf16: Vec<u8> = family.encode_utf16().flat_map(|u| u.to_be_bytes()).collect();
        let mut name = vec![0, 0, 0, 1, 0, 18];
        name.extend([0, 3, 0, 1, 0x04, 0x09, 0, 1]);
        name.extend((utf16.len() as u16).to_be_bytes());
        name.extend([0, 0]);
        name.extend(&utf16);
        let mut os2 = vec![0u8; 78];
        os2[4..6].copy_from_slice(&700u16.to_be_bytes());
        os2[8..10].copy_from_slice(&fs_type.to_be_bytes());
        os2[63] = 1;
        let tables: [(&[u8; 4], Vec<u8>); 2] = [(b"OS/2", os2), (b"name", name)];
        let mut out = vec![0, 1, 0, 0, 0, tables.len() as u8, 0, 0, 0, 0, 0, 0];
        let mut off = 12 + 16 * tables.len();
        let mut body = vec![];
        for (tag, data) in &tables {
            out.extend(*tag);
            out.extend([0, 0, 0, 0]);
            out.extend((off as u32).to_be_bytes());
            out.extend((data.len() as u32).to_be_bytes());
            body.extend(data);
            while body.len() % 4 != 0 {
                body.push(0);
            }
            off = 12 + 16 * tables.len() + body.len();
        }
        out.extend(body);
        out
    }

    #[test]
    fn reads_name_weight_and_embedding_bits() {
        let f = font_info(&tiny_font("Test Sans", 0)).unwrap();
        assert_eq!(f.family, "Test Sans");
        assert_eq!(f.weight, 700);
        assert!(f.italic);
        assert!(f.embeddable() && f.subsettable());
        let locked = font_info(&tiny_font("Locked", 0x0002)).unwrap();
        assert!(!locked.embeddable());
        assert!(web_font(&tiny_font("Locked", 0x0002), &base_chars()).is_none());
        assert!(font_info(b"not a font at all").is_none());
    }

    /// 이 PC 에 있는 실제 글꼴로 서브셋·WOFF2 확인 (없으면 건너뜀)
    #[test]
    fn subsets_real_font_when_available() {
        for path in ["C:/Windows/Fonts/malgun.ttf", "C:/Windows/Fonts/arial.ttf"] {
            let Ok(bytes) = std::fs::read(path) else { continue };
            let info = font_info(&bytes).unwrap();
            let mut f = std::fs::File::open(path).unwrap();
            assert_eq!(font_info_read(&mut f).as_ref(), Some(&info));
            let mut chars = base_chars();
            chars.extend("안녕하세요 슬라이드".chars());
            let w = web_font(&bytes, &chars).unwrap();
            assert_eq!(&w[0..4], b"wOF2", "{path}");
            assert!(w.len() * 5 < bytes.len(), "{path}: {} → {}", bytes.len(), w.len());
        }
    }
}

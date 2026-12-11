//! 그림 PDF 내보내기: 슬라이드마다 렌더한 JPEG 한 장을 쪽 하나에 꽉 채운다.
//!
//! 슬라이드 그림은 UI(웹뷰)가 화면과 같은 렌더러로 만든다. 그래서 글꼴·배치가 화면 그대로 남는다.
//! 대신 글자는 그림이라 선택·검색이 안 된다 (글자를 고를 수 있는 PDF 는 인쇄 → PDF로 저장).
//! JPEG 는 다시 압축하지 않고 DCTDecode 로 그대로 넣는다.

use std::fmt::Write as _;

/// 쪽 높이 (pt). 16:9 는 13.333 × 7.5 인치, 4:3 은 10 × 7.5 인치로 PowerPoint 와 같다.
pub const PAGE_HEIGHT_PT: f32 = 540.0;

#[derive(Debug, thiserror::Error, PartialEq, Eq)]
pub enum PdfError {
    #[error("쪽이 없음")]
    Empty,
    #[error("{0}쪽 그림이 JPEG 가 아님")]
    NotJpeg(usize),
}

/// JPEG 머리말에서 읽은 크기와 색 성분 수.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct JpegInfo {
    pub width: u32,
    pub height: u32,
    pub components: u8,
}

/// JPEG 의 SOF 표지에서 크기를 읽는다. JPEG 가 아니거나 깨졌으면 None.
pub fn jpeg_info(data: &[u8]) -> Option<JpegInfo> {
    if data.len() < 4 || data[0] != 0xFF || data[1] != 0xD8 {
        return None;
    }
    let mut i = 2;
    while i + 4 <= data.len() {
        if data[i] != 0xFF {
            return None;
        }
        let marker = data[i + 1];
        // 채움 바이트
        if marker == 0xFF {
            i += 1;
            continue;
        }
        // 길이 없는 표지
        if marker == 0x01 || (0xD0..=0xD7).contains(&marker) {
            i += 2;
            continue;
        }
        let len = u16::from_be_bytes([data[i + 2], data[i + 3]]) as usize;
        if len < 2 {
            return None;
        }
        // SOF0..SOF15 (C4 허프만, C8 예약, CC 산술 부호표 제외)
        if (0xC0..=0xCF).contains(&marker) && !matches!(marker, 0xC4 | 0xC8 | 0xCC) {
            let s = i + 4;
            if s + 6 > data.len() {
                return None;
            }
            let height = u16::from_be_bytes([data[s + 1], data[s + 2]]) as u32;
            let width = u16::from_be_bytes([data[s + 3], data[s + 4]]) as u32;
            let components = data[s + 5];
            if width == 0 || height == 0 || !matches!(components, 1 | 3 | 4) {
                return None;
            }
            return Some(JpegInfo { width, height, components });
        }
        // 그림 자료 시작 전까지 SOF 가 없으면 잘못된 파일
        if marker == 0xDA {
            return None;
        }
        i += 2 + len;
    }
    None
}

/// 문서 크기(px)에 맞는 쪽 크기 (pt). 높이는 7.5 인치로 두고 폭을 비율대로 맞춘다.
pub fn page_size_pt(width_px: f32, height_px: f32) -> (f32, f32) {
    if width_px <= 0.0 || height_px <= 0.0 || !width_px.is_finite() || !height_px.is_finite() {
        return (PAGE_HEIGHT_PT * 16.0 / 9.0, PAGE_HEIGHT_PT);
    }
    (PAGE_HEIGHT_PT * width_px / height_px, PAGE_HEIGHT_PT)
}

/// PDF 문자열 (UTF-16BE, 16진수). 한글 제목도 문서 정보에 그대로 보인다.
fn pdf_text(s: &str) -> String {
    let mut out = String::from("<FEFF");
    for u in s.encode_utf16() {
        let _ = write!(out, "{u:04X}");
    }
    out.push('>');
    out
}

/// JPEG 쪽들로 PDF 를 만든다. 쪽마다 그림 하나를 쪽 크기(pt)에 꽉 채운다.
pub fn jpeg_pdf(pages: &[&[u8]], page_w: f32, page_h: f32, title: &str) -> Result<Vec<u8>, PdfError> {
    if pages.is_empty() {
        return Err(PdfError::Empty);
    }
    let infos = pages
        .iter()
        .enumerate()
        .map(|(i, p)| jpeg_info(p).ok_or(PdfError::NotJpeg(i + 1)))
        .collect::<Result<Vec<_>, _>>()?;

    // 객체 번호: 1 카탈로그, 2 쪽 목록, 3 문서 정보, 그 뒤 쪽마다 (쪽, 내용, 그림) 3개
    let n = pages.len();
    let page_obj = |i: usize| 4 + i * 3;
    let mut out: Vec<u8> = Vec::with_capacity(pages.iter().map(|p| p.len()).sum::<usize>() + 1024 * n);
    let mut offsets: Vec<usize> = vec![0; 3 + n * 3 + 1];
    out.extend_from_slice(b"%PDF-1.4\n%\xE2\xE3\xCF\xD3\n");

    let mut obj = |out: &mut Vec<u8>, num: usize, body: &[u8]| {
        offsets[num] = out.len();
        out.extend_from_slice(format!("{num} 0 obj\n").as_bytes());
        out.extend_from_slice(body);
        out.extend_from_slice(b"\nendobj\n");
    };

    obj(&mut out, 1, b"<< /Type /Catalog /Pages 2 0 R >>");
    let kids = (0..n).map(|i| format!("{} 0 R", page_obj(i))).collect::<Vec<_>>().join(" ");
    obj(&mut out, 2, format!("<< /Type /Pages /Kids [{kids}] /Count {n} >>").as_bytes());
    obj(
        &mut out,
        3,
        format!("<< /Title {} /Producer {} >>", pdf_text(title), pdf_text("SlideFlow")).as_bytes(),
    );

    let (w, h) = (fmt_num(page_w), fmt_num(page_h));
    for (i, (jpeg, info)) in pages.iter().zip(&infos).enumerate() {
        let (p, c, im) = (page_obj(i), page_obj(i) + 1, page_obj(i) + 2);
        obj(
            &mut out,
            p,
            format!(
                "<< /Type /Page /Parent 2 0 R /MediaBox [0 0 {w} {h}] /Resources << /XObject << /Im0 {im} 0 R >> >> /Contents {c} 0 R >>"
            )
            .as_bytes(),
        );
        let content = format!("q {w} 0 0 {h} 0 0 cm /Im0 Do Q");
        obj(
            &mut out,
            c,
            format!("<< /Length {} >>\nstream\n{content}\nendstream", content.len()).as_bytes(),
        );
        let (space, decode) = match info.components {
            1 => ("/DeviceGray", ""),
            // Adobe CMYK JPEG 는 대개 반전돼 있다
            4 => ("/DeviceCMYK", " /Decode [1 0 1 0 1 0 1 0]"),
            _ => ("/DeviceRGB", ""),
        };
        let mut body = format!(
            "<< /Type /XObject /Subtype /Image /Width {} /Height {} /ColorSpace {space} /BitsPerComponent 8 /Filter /DCTDecode{decode} /Length {} >>\nstream\n",
            info.width,
            info.height,
            jpeg.len()
        )
        .into_bytes();
        body.extend_from_slice(jpeg);
        body.extend_from_slice(b"\nendstream");
        obj(&mut out, im, &body);
    }

    let xref = out.len();
    let count = offsets.len();
    out.extend_from_slice(format!("xref\n0 {count}\n0000000000 65535 f \n").as_bytes());
    for off in &offsets[1..] {
        out.extend_from_slice(format!("{off:010} 00000 n \n").as_bytes());
    }
    out.extend_from_slice(format!("trailer\n<< /Size {count} /Root 1 0 R /Info 3 0 R >>\nstartxref\n{xref}\n%%EOF\n").as_bytes());
    Ok(out)
}

/// 소수점 둘째 자리까지, 끝의 0 은 뺀다
fn fmt_num(v: f32) -> String {
    let s = format!("{v:.2}");
    let s = s.trim_end_matches('0').trim_end_matches('.');
    if s.is_empty() || s == "-" { "0".into() } else { s.to_string() }
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::codecs::jpeg::JpegEncoder;
    use image::{ExtendedColorType, ImageEncoder};

    fn jpeg(w: u32, h: u32, gray: bool) -> Vec<u8> {
        let mut out = vec![];
        let enc = JpegEncoder::new_with_quality(&mut out, 90);
        if gray {
            enc.write_image(&vec![128u8; (w * h) as usize], w, h, ExtendedColorType::L8)
                .unwrap();
        } else {
            enc.write_image(&vec![200u8; (w * h * 3) as usize], w, h, ExtendedColorType::Rgb8)
                .unwrap();
        }
        out
    }

    fn find(hay: &[u8], needle: &[u8]) -> Option<usize> {
        hay.windows(needle.len()).position(|w| w == needle)
    }

    #[test]
    fn reads_jpeg_size() {
        assert_eq!(
            jpeg_info(&jpeg(16, 9, false)),
            Some(JpegInfo {
                width: 16,
                height: 9,
                components: 3
            })
        );
        assert_eq!(jpeg_info(&jpeg(5, 7, true)).map(|i| i.components), Some(1));
        assert_eq!(jpeg_info(b"\x89PNG\r\n\x1a\n"), None);
        assert_eq!(jpeg_info(&[0xFF, 0xD8, 0xFF]), None);
    }

    #[test]
    fn page_size_follows_aspect() {
        assert_eq!(page_size_pt(1920.0, 1080.0), (960.0, 540.0));
        assert_eq!(page_size_pt(1024.0, 768.0), (720.0, 540.0));
        assert_eq!(page_size_pt(0.0, 0.0), (960.0, 540.0));
    }

    #[test]
    fn writes_valid_structure() {
        let a = jpeg(32, 18, false);
        let b = jpeg(32, 18, true);
        let pdf = jpeg_pdf(&[&a, &b], 960.0, 540.0, "발표 자료").unwrap();
        assert!(pdf.starts_with(b"%PDF-1.4\n"));
        assert!(pdf.ends_with(b"%%EOF\n"));
        let text = String::from_utf8_lossy(&pdf);
        assert!(text.contains("/Count 2"));
        assert!(text.contains("/MediaBox [0 0 960 540]"));
        assert!(text.contains("/ColorSpace /DeviceGray"));
        // 제목은 UTF-16BE
        assert!(text.contains("<FEFFBC1CD45C0020C790B8CC>"));

        // startxref 가 xref 표를 가리키고, 표의 위치마다 해당 객체가 있다
        let sx = find(&pdf, b"startxref\n").unwrap() + 10;
        let end = sx + pdf[sx..].iter().position(|&c| c == b'\n').unwrap();
        let xref: usize = std::str::from_utf8(&pdf[sx..end]).unwrap().parse().unwrap();
        assert!(pdf[xref..].starts_with(b"xref\n0 10\n"));
        let table = std::str::from_utf8(&pdf[xref..sx]).unwrap();
        for (num, line) in table.lines().skip(3).take(9).enumerate() {
            let off: usize = line[..10].parse().unwrap();
            let head = format!("{} 0 obj\n", num + 1);
            assert!(pdf[off..].starts_with(head.as_bytes()), "객체 {} 위치", num + 1);
        }
        // 그림 바이트가 그대로 들어간다
        assert!(find(&pdf, &a).is_some());
        assert!(find(&pdf, &b).is_some());
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(jpeg_pdf(&[], 960.0, 540.0, "x"), Err(PdfError::Empty));
        let a = jpeg(4, 4, false);
        assert_eq!(jpeg_pdf(&[&a, b"not a jpeg"], 960.0, 540.0, "x"), Err(PdfError::NotJpeg(2)));
    }

    #[test]
    fn formats_numbers() {
        assert_eq!(fmt_num(960.0), "960");
        assert_eq!(fmt_num(720.5), "720.5");
        assert_eq!(fmt_num(0.004), "0");
    }
}

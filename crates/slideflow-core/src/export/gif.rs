//! 애니메이션 GIF 내보내기 (PNG 슬라이드 이미지 프레임 묶음 → `.gif`).

use image::codecs::gif::{GifEncoder, Repeat};
use image::imageops::FilterType;
use image::{Delay, Frame};

use crate::{Error, Result};

/// PNG 슬라이드 프레임들을 지정한 프레임 지연(ms)으로 애니메이션 GIF로 인코딩한다.
pub fn encode_gif(frames_png: &[&[u8]], delay_ms: u32, loop_forever: bool) -> Result<Vec<u8>> {
    if frames_png.is_empty() {
        return Err(Error::Invalid("GIF로 만들 슬라이드가 없음".into()));
    }
    let delay = Delay::from_numer_denom_ms(delay_ms.max(20), 1);
    let mut base_size: Option<(u32, u32)> = None;
    let mut frames = Vec::with_capacity(frames_png.len());

    for bytes in frames_png {
        let img = image::load_from_memory(bytes)
            .map_err(|e| Error::Invalid(format!("PNG 프레임을 읽을 수 없음: {e}")))?
            .to_rgba8();
        let (w, h) = (img.width().max(1), img.height().max(1));
        let (tw, th) = *base_size.get_or_insert((w, h));
        let rgba = if (w, h) == (tw, th) {
            img
        } else {
            image::imageops::resize(&img, tw, th, FilterType::Triangle)
        };
        frames.push(Frame::from_parts(rgba, 0, 0, delay));
    }

    let mut out = Vec::new();
    {
        let mut enc = GifEncoder::new_with_speed(&mut out, 10);
        enc.set_repeat(if loop_forever { Repeat::Infinite } else { Repeat::Finite(0) })
            .map_err(|e| Error::Invalid(format!("GIF 반복 설정 실패: {e}")))?;
        enc.encode_frames(frames)
            .map_err(|e| Error::Invalid(format!("GIF 인코딩 실패: {e}")))?;
    }
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::encode_gif;
    use image::{ImageFormat, Rgba, RgbaImage};
    use std::io::Cursor;

    fn png_solid(r: u8, g: u8, b: u8) -> Vec<u8> {
        let img = RgbaImage::from_pixel(8, 6, Rgba([r, g, b, 255]));
        let mut buf = Cursor::new(Vec::new());
        img.write_to(&mut buf, ImageFormat::Png).unwrap();
        buf.into_inner()
    }

    #[test]
    fn gif_encodes_multiple_frames_with_header() {
        let f1 = png_solid(255, 0, 0);
        let f2 = png_solid(0, 0, 255);
        let bytes = encode_gif(&[&f1, &f2], 1000, true).unwrap();
        assert!(bytes.len() > 20);
        assert_eq!(&bytes[..6], b"GIF89a");
    }

    #[test]
    fn gif_rejects_empty_frames() {
        assert!(encode_gif(&[], 1000, true).is_err());
    }
}

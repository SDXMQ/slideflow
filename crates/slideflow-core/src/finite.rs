//! 직렬화 가능한 값 안에 무한대·NaN 이 있는지 검사.
//!
//! JSON 에는 무한대가 없어서 `serde_json` 은 무한대를 `null` 로 쓴다. 그러면 저장한 문서를
//! 다시 읽을 때 숫자 자리에 `null` 이 와서 불러오기가 실패한다. 입력 JSON 의 `1e39` 같은 값은
//! f32 로 읽으면 무한대가 되므로, 문서를 바꾸는 명령은 적용 전에 이 검사를 거친다.

use serde::ser::{self, Serialize};

/// 값 안 어딘가에 유한하지 않은 f32/f64 가 있으면 true.
pub fn has_non_finite<T: Serialize + ?Sized>(value: &T) -> bool {
    value.serialize(Finder).is_err()
}

#[derive(Debug)]
struct Found;

impl std::fmt::Display for Found {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str("non-finite number")
    }
}
impl std::error::Error for Found {}
impl ser::Error for Found {
    fn custom<M: std::fmt::Display>(_: M) -> Self {
        Found
    }
}

/// 값을 훑기만 하는 직렬화기. 유한하지 않은 숫자를 만나면 `Found` 오류로 멈춘다.
struct Finder;

type R = Result<(), Found>;

macro_rules! ok_scalar {
    ($($name:ident: $ty:ty),* $(,)?) => {
        $(fn $name(self, _: $ty) -> R { Ok(()) })*
    };
}

impl ser::Serializer for Finder {
    type Ok = ();
    type Error = Found;
    type SerializeSeq = Finder;
    type SerializeTuple = Finder;
    type SerializeTupleStruct = Finder;
    type SerializeTupleVariant = Finder;
    type SerializeMap = Finder;
    type SerializeStruct = Finder;
    type SerializeStructVariant = Finder;

    ok_scalar!(
        serialize_bool: bool,
        serialize_i8: i8,
        serialize_i16: i16,
        serialize_i32: i32,
        serialize_i64: i64,
        serialize_u8: u8,
        serialize_u16: u16,
        serialize_u32: u32,
        serialize_u64: u64,
        serialize_char: char,
        serialize_str: &str,
        serialize_bytes: &[u8],
    );

    fn serialize_f32(self, v: f32) -> R {
        if v.is_finite() { Ok(()) } else { Err(Found) }
    }
    fn serialize_f64(self, v: f64) -> R {
        if v.is_finite() { Ok(()) } else { Err(Found) }
    }
    fn serialize_none(self) -> R {
        Ok(())
    }
    fn serialize_some<T: Serialize + ?Sized>(self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn serialize_unit(self) -> R {
        Ok(())
    }
    fn serialize_unit_struct(self, _: &'static str) -> R {
        Ok(())
    }
    fn serialize_unit_variant(self, _: &'static str, _: u32, _: &'static str) -> R {
        Ok(())
    }
    fn serialize_newtype_struct<T: Serialize + ?Sized>(self, _: &'static str, v: &T) -> R {
        v.serialize(Finder)
    }
    fn serialize_newtype_variant<T: Serialize + ?Sized>(self, _: &'static str, _: u32, _: &'static str, v: &T) -> R {
        v.serialize(Finder)
    }
    fn serialize_seq(self, _: Option<usize>) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_tuple(self, _: usize) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_tuple_struct(self, _: &'static str, _: usize) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_tuple_variant(self, _: &'static str, _: u32, _: &'static str, _: usize) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_map(self, _: Option<usize>) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_struct(self, _: &'static str, _: usize) -> Result<Finder, Found> {
        Ok(Finder)
    }
    fn serialize_struct_variant(self, _: &'static str, _: u32, _: &'static str, _: usize) -> Result<Finder, Found> {
        Ok(Finder)
    }
}

impl ser::SerializeSeq for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_element<T: Serialize + ?Sized>(&mut self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeTuple for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_element<T: Serialize + ?Sized>(&mut self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeTupleStruct for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeTupleVariant for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeMap for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_key<T: Serialize + ?Sized>(&mut self, k: &T) -> R {
        k.serialize(Finder)
    }
    fn serialize_value<T: Serialize + ?Sized>(&mut self, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeStruct for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, _: &'static str, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}
impl ser::SerializeStructVariant for Finder {
    type Ok = ();
    type Error = Found;
    fn serialize_field<T: Serialize + ?Sized>(&mut self, _: &'static str, v: &T) -> R {
        v.serialize(Finder)
    }
    fn end(self) -> R {
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::has_non_finite;

    #[test]
    fn finds_nested_non_finite() {
        assert!(!has_non_finite(&vec![(1.0f32, Some(2.0f64))]));
        assert!(has_non_finite(&vec![(1.0f32, Some(f64::NAN))]));
        assert!(has_non_finite(&Some(vec![f32::INFINITY])));
    }
}

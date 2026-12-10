//! 표·차트·다이어그램·수식·3D 모델 요소의 내용 (`Content` 의 개체 변형들).
//!
//! 모두 `Content` 안에 `"type"` 태그로 들어간다. 새 필드는 `#[serde(default)]` 로만 추가한다.

use serde::{Deserialize, Serialize};

use crate::model::{Color, TextAlign};

// ---------- 표 ----------

/// 표. 열 너비·행 높이는 비율(합이 아무 값이어도 됨)이라 요소 크기를 바꾸면 같이 늘어난다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableContent {
    /// 열 너비 비율.
    pub columns: Vec<f32>,
    pub rows: Vec<TableRow>,
    /// 첫 행을 머리글로 (강조색 배경, 굵게).
    #[serde(default = "yes")]
    pub header_row: bool,
    /// 줄무늬 행.
    #[serde(default = "yes")]
    pub banded_rows: bool,
    /// 첫째 열 굵게.
    #[serde(default)]
    pub first_column: bool,
    /// 강조색 (머리글 배경·줄무늬). 없으면 테마 강조색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub accent: Option<Color>,
    /// 글자 크기 (px).
    #[serde(default = "table_font_size")]
    pub font_size: f32,
    /// 기본 글자색. 없으면 테마 글자색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_color: Option<Color>,
    /// 테두리 색. 없으면 옅은 회색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub border_color: Option<Color>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableRow {
    /// 행 높이 비율.
    #[serde(default = "one")]
    pub height: f32,
    pub cells: Vec<TableCell>,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TableCell {
    /// 일반 텍스트 (`\n` 은 줄바꿈).
    #[serde(default)]
    pub text: String,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub bold: bool,
    #[serde(default, skip_serializing_if = "std::ops::Not::not")]
    pub italic: bool,
    #[serde(default)]
    pub align: TextAlign,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub fill: Option<Color>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
}

/// 표 크기 한도 (행·열 각각).
pub const TABLE_MAX: usize = 60;

impl TableContent {
    /// `rows`×`cols` 빈 표.
    pub fn new(rows: usize, cols: usize) -> Self {
        Self {
            columns: vec![1.0; cols],
            rows: (0..rows)
                .map(|_| TableRow {
                    height: 1.0,
                    cells: vec![TableCell::default(); cols],
                })
                .collect(),
            header_row: true,
            banded_rows: true,
            first_column: false,
            accent: None,
            font_size: table_font_size(),
            text_color: None,
            border_color: None,
        }
    }

    /// 모든 행의 칸 수가 열 수와 같고 크기가 한도 안인지.
    pub fn validate(&self) -> Result<(), String> {
        let cols = self.columns.len();
        if cols == 0 || self.rows.is_empty() {
            return Err("표는 1행 1열 이상".into());
        }
        if cols > TABLE_MAX || self.rows.len() > TABLE_MAX {
            return Err(format!("표는 {TABLE_MAX}행·{TABLE_MAX}열까지"));
        }
        if let Some(i) = self.rows.iter().position(|r| r.cells.len() != cols) {
            return Err(format!("{}번째 행의 칸 수가 열 수({cols})와 다름", i + 1));
        }
        if self
            .columns
            .iter()
            .chain(self.rows.iter().map(|r| &r.height))
            .any(|v| !v.is_finite() || *v <= 0.0)
        {
            return Err("열 너비·행 높이는 0보다 커야 함".into());
        }
        Ok(())
    }
}

fn table_font_size() -> f32 {
    28.0
}

pub(crate) fn yes() -> bool {
    true
}

pub(crate) fn one() -> f32 {
    1.0
}

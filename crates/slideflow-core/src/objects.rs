//! 표·차트·다이어그램·수식·3D 모델·코드 블록 요소의 내용 (`Content` 의 개체 변형들).
//!
//! 모두 `Content` 안에 `"type"` 태그로 들어간다. 새 필드는 `#[serde(default)]` 로만 추가한다.

use serde::{Deserialize, Serialize};

use crate::model::{Color, Id, TextAlign};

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
    /// 셀 병합: 이 칸이 오른쪽으로 차지하는 열 수 (0·1 = 병합 안 함).
    /// 가려진 칸은 그대로 남아 있고 그리지만 않는다 ([`TableContent::covering`]).
    #[serde(default, skip_serializing_if = "span_is_one")]
    pub col_span: u32,
    /// 셀 병합: 아래로 차지하는 행 수 (0·1 = 병합 안 함).
    #[serde(default, skip_serializing_if = "span_is_one")]
    pub row_span: u32,
}

fn span_is_one(v: &u32) -> bool {
    *v <= 1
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

    /// 칸마다 그 칸을 그리는 칸 (row, col). 자기 자신이면 그리는 칸이고, 아니면 병합으로 가려진 칸이다.
    /// 병합 범위는 표 안으로 자르고, 이미 가려진 칸의 병합은 무시한다 (위·왼쪽 칸이 먼저).
    pub fn covering(&self) -> Vec<Vec<(usize, usize)>> {
        let cols = self.columns.len();
        let nr = self.rows.len();
        let mut owner: Vec<Vec<Option<(usize, usize)>>> = vec![vec![None; cols]; nr];
        for r in 0..nr {
            for c in 0..cols {
                if owner[r][c].is_some() {
                    continue;
                }
                let (cs, rs) = self.span_at(r, c);
                // 이미 다른 칸이 차지한 곳과 겹치면 그만큼 줄인다
                let cs2 = owner[r][c..c + cs].iter().position(Option::is_some).unwrap_or(cs).max(1);
                let rs2 = owner[r..r + rs]
                    .iter()
                    .position(|row| row[c..c + cs2].iter().any(Option::is_some))
                    .unwrap_or(rs);
                for row in owner.iter_mut().skip(r).take(rs2.max(1)) {
                    for cell in row.iter_mut().skip(c).take(cs2) {
                        *cell = Some((r, c));
                    }
                }
            }
        }
        owner
            .into_iter()
            .enumerate()
            .map(|(r, row)| row.into_iter().enumerate().map(|(c, o)| o.unwrap_or((r, c))).collect())
            .collect()
    }

    /// (r, c) 칸의 병합 크기 (열 수, 행 수), 표 안으로 자른 값.
    pub fn span_at(&self, r: usize, c: usize) -> (usize, usize) {
        let Some(cell) = self.rows.get(r).and_then(|row| row.cells.get(c)) else {
            return (1, 1);
        };
        let cs = (cell.col_span.max(1) as usize).min(self.columns.len().saturating_sub(c)).max(1);
        let rs = (cell.row_span.max(1) as usize).min(self.rows.len().saturating_sub(r)).max(1);
        (cs, rs)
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

// ---------- 차트 ----------

/// 차트. 정적 SVG 로 그린다 (런타임 JS 없음). 값이 빈 칸이면 `None`.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartContent {
    pub kind: ChartKind,
    /// 항목 이름 (가로축 / 원형 조각).
    pub categories: Vec<String>,
    pub series: Vec<ChartSeries>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub title: String,
    #[serde(default)]
    pub legend: LegendPosition,
    /// 값 표시.
    #[serde(default)]
    pub data_labels: bool,
    /// 눈금선.
    #[serde(default = "yes")]
    pub gridlines: bool,
    /// 기본 글자 크기 (px).
    #[serde(default = "chart_font_size")]
    pub font_size: f32,
    /// 글자·축 색. 없으면 테마 글자색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub text_color: Option<Color>,
    /// 슬라이드가 나타날 때 막대가 자라는 등의 등장 효과 (CSS 만 사용).
    #[serde(default = "yes")]
    pub animate: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ChartKind {
    Column,
    StackedColumn,
    Bar,
    StackedBar,
    Line,
    Area,
    Pie,
    Doughnut,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LegendPosition {
    None,
    Top,
    #[default]
    Bottom,
    Right,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ChartSeries {
    pub name: String,
    pub values: Vec<Option<f64>>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
}

/// 차트 크기 한도.
pub const CHART_MAX_CATEGORIES: usize = 200;
pub const CHART_MAX_SERIES: usize = 30;

impl ChartContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.categories.is_empty() || self.series.is_empty() {
            return Err("차트에는 항목과 계열이 하나 이상 있어야 함".into());
        }
        if self.categories.len() > CHART_MAX_CATEGORIES || self.series.len() > CHART_MAX_SERIES {
            return Err(format!("차트는 항목 {CHART_MAX_CATEGORIES}개·계열 {CHART_MAX_SERIES}개까지"));
        }
        let n = self.categories.len();
        if let Some(s) = self.series.iter().find(|s| s.values.len() != n) {
            return Err(format!("계열 '{}'의 값 수가 항목 수({n})와 다름", s.name));
        }
        if self.series.iter().flat_map(|s| &s.values).flatten().any(|v| !v.is_finite()) {
            return Err("차트 값은 유한한 숫자여야 함".into());
        }
        Ok(())
    }
}

fn chart_font_size() -> f32 {
    22.0
}

// ---------- 다이어그램 ----------

/// 다이어그램 (프로세스·주기·계층 구조 등). 항목은 개요처럼 한 줄씩이고 `level` 이 들여쓰기 수준.
/// 레이아웃을 바꿔도 항목은 그대로라 같은 내용을 다른 모양으로 바로 바꿔 볼 수 있다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagramContent {
    pub layout: DiagramLayout,
    pub items: Vec<DiagramItem>,
    #[serde(default)]
    pub palette: DiagramPalette,
    /// 기본색. 없으면 테마 강조색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
    /// 글자 크기 (px). 없으면 상자 크기에 맞춰 자동.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub font_size: Option<f32>,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagramLayout {
    /// 상자와 화살표
    Process,
    /// 갈매기형 단계
    Chevron,
    /// 원형 순환
    Cycle,
    /// 조직도 (들여쓰기 = 아래 단계)
    Hierarchy,
    /// 세로 목록 (제목 + 하위 항목)
    List,
    Pyramid,
    Funnel,
    /// 겹치는 원
    Venn,
    /// 가운데 + 둘레
    Radial,
    Timeline,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DiagramPalette {
    /// 기본색 하나
    #[default]
    Accent,
    /// 기본색에서 점점 밝게
    Gradient,
    /// 항목마다 다른 색
    Colorful,
    /// 윤곽선만
    Outline,
}

#[derive(Debug, Clone, PartialEq, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DiagramItem {
    pub text: String,
    /// 들여쓰기 수준 (0 = 최상위).
    #[serde(default)]
    pub level: u8,
}

pub const DIAGRAM_MAX_ITEMS: usize = 80;
pub const DIAGRAM_MAX_LEVEL: u8 = 6;

impl DiagramContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.items.is_empty() || self.items.len() > DIAGRAM_MAX_ITEMS {
            return Err(format!("다이어그램 항목은 1~{DIAGRAM_MAX_ITEMS}개"));
        }
        if self.items.iter().any(|i| i.level > DIAGRAM_MAX_LEVEL) {
            return Err(format!("들여쓰기는 {DIAGRAM_MAX_LEVEL}단계까지"));
        }
        if self.font_size.is_some_and(|f| !(4.0..=200.0).contains(&f)) {
            return Err("글자 크기는 4~200px".into());
        }
        Ok(())
    }
}

// ---------- 수식 ----------

/// 수식 (LaTeX 로 입력, 내보낼 때 MathML).
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct EquationContent {
    pub latex: String,
    /// 없으면 검정에 가까운 기본 글자색
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
    #[serde(default = "eq_size")]
    pub font_size: f32,
    #[serde(default = "eq_align")]
    pub align: TextAlign,
}

fn eq_align() -> TextAlign {
    TextAlign::Center
}

fn eq_size() -> f32 {
    48.0
}

impl EquationContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.latex.chars().count() > crate::latex::MAX_LATEX {
            return Err(format!("수식은 {}자까지", crate::latex::MAX_LATEX));
        }
        if !(6.0..=300.0).contains(&self.font_size) {
            return Err("글자 크기는 6~300px".into());
        }
        Ok(())
    }
}

// ---------- 3D 모델 ----------

/// 3D 모델 (glTF 바이너리 .glb, OBJ, STL). 모델 바이트는 `AssetKind::Model` 에셋.
/// 편집 화면과 런타임 없는 정지 화면은 `poster_asset_id` 그림을 보여 주고,
/// 슬라이드 쇼에서는 런타임 모듈이 실제로 그려 돌리거나 끌어서 돌려 보게 한다.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Model3dContent {
    pub asset_id: Id,
    /// 정지 그림 (PNG 에셋). 에디터가 같은 렌더러로 만들어 둔다.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub poster_asset_id: Option<Id>,
    /// 좌우 회전 (도)
    #[serde(default = "model_yaw")]
    pub yaw: f32,
    /// 위아래 기울기 (도, -89~89)
    #[serde(default = "model_pitch")]
    pub pitch: f32,
    /// 1 = 상자에 꼭 맞게
    #[serde(default = "one")]
    pub zoom: f32,
    /// 슬라이드 쇼에서 저절로 돌기
    #[serde(default = "yes")]
    pub auto_rotate: bool,
    /// 초당 회전 (도, 음수면 반대로)
    #[serde(default = "model_speed")]
    pub rotate_speed: f32,
    /// 슬라이드 쇼에서 끌어서 돌려 보기
    #[serde(default = "yes")]
    pub interactive: bool,
    /// 재질 색이 없는 모델(STL 등)의 색. 없으면 회색.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub color: Option<Color>,
}

fn model_yaw() -> f32 {
    30.0
}

fn model_pitch() -> f32 {
    15.0
}

fn model_speed() -> f32 {
    20.0
}

impl Model3dContent {
    pub fn validate(&self) -> Result<(), String> {
        let finite = [self.yaw, self.pitch, self.zoom, self.rotate_speed].iter().all(|v| v.is_finite());
        if !finite || !(-89.0..=89.0).contains(&self.pitch) || !(0.1..=10.0).contains(&self.zoom) || self.rotate_speed.abs() > 720.0 {
            return Err("3D 모델 보기 값이 범위를 벗어남".into());
        }
        Ok(())
    }
}

// ---------- 코드 블록 ----------

/// 코드 블록: 사용자가 쓴 HTML·CSS·JS 를 격리된 iframe(sandbox="allow-scripts") 안에서 돌린다.
/// 슬라이드 쇼·미리 보기·내보낸 HTML 에서 실행되고, 편집 캔버스에는 자리 표시만 보인다.
/// `libraries` 는 [`crate::export::code::LIBRARIES`] 의 id (CDN 에서 버전 고정·무결성 검사로 불러온다).
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CodeContent {
    #[serde(default)]
    pub html: String,
    #[serde(default)]
    pub css: String,
    /// `<script type="module">` 로 실행된다 (`import * as THREE from "three"` 가능).
    #[serde(default)]
    pub js: String,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub libraries: Vec<String>,
    /// 쇼에서 마우스·키 입력을 코드가 받는다. false 면 누르면 슬라이드가 넘어간다.
    #[serde(default = "yes")]
    pub interactive: bool,
    /// 편집 화면 자리 표시에 쓰는 이름 (비면 "코드 블록").
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub name: String,
}

/// 코드 블록 HTML·CSS·JS 를 합친 최대 크기 (바이트).
pub const MAX_CODE_BYTES: usize = 1024 * 1024;

impl Default for CodeContent {
    fn default() -> Self {
        Self {
            html: String::new(),
            css: String::new(),
            js: String::new(),
            libraries: vec![],
            interactive: true,
            name: String::new(),
        }
    }
}

impl CodeContent {
    pub fn validate(&self) -> Result<(), String> {
        if self.html.len() + self.css.len() + self.js.len() > MAX_CODE_BYTES {
            return Err("코드 블록은 HTML·CSS·JS 를 합쳐 1MB 까지".into());
        }
        if self.name.chars().count() > 80 {
            return Err("코드 블록 이름은 80자까지".into());
        }
        for (i, id) in self.libraries.iter().enumerate() {
            if crate::export::code::library(id).is_none() {
                return Err(format!("알 수 없는 라이브러리: {id}"));
            }
            if self.libraries[..i].contains(id) {
                return Err(format!("라이브러리가 두 번 들어 있음: {id}"));
            }
        }
        Ok(())
    }
}

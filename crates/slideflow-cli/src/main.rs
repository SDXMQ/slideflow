//! `slideflow` CLI. 앱 없이 문서를 만들고 HTML 로 내보내는 최소 도구 (M0).
//!
//! 입력 형식은 확장자로 판단: `.sflow`(ZIP), `.json`(document.json), `.html`(소스 내장 HTML).

use std::fs::File;
use std::io::BufReader;
use std::path::{Path, PathBuf};

use anyhow::{Context, Result, bail};
use clap::{Parser, Subcommand};
use slideflow_core::export::html::{self, DataUriResolver, ExportOptions};
use slideflow_core::export::site;
use slideflow_core::format::sflow;
use slideflow_core::{MemoryAssets, Presentation, import, sample};

#[derive(Parser)]
#[command(name = "slideflow", version, about = "SlideFlow 명령줄 도구")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Subcommand)]
enum Cmd {
    /// 새 문서 생성 (.sflow 또는 .json)
    New {
        /// 출력 경로
        output: PathBuf,
        /// 빈 문서 대신 데모 문서
        #[arg(long)]
        sample: bool,
        /// 문서 제목
        #[arg(long, default_value = "새 프레젠테이션")]
        title: String,
    },
    /// 단일 HTML 로 내보내기 (--zip 이면 HTML·CSS·JS·에셋을 나눈 웹사이트 zip)
    Export {
        /// 입력 (.sflow / .json / .html / .pptx)
        input: PathBuf,
        /// 출력 파일 (기본: 입력 이름.html, --zip 이면 입력 이름.zip)
        #[arg(short, long)]
        output: Option<PathBuf>,
        /// 소스 JSON 을 내장하지 않음 (앱에서 다시 열 수 없게 됨)
        #[arg(long)]
        no_source: bool,
        /// 런타임 JS 를 넣지 않음 (정적 페이지)
        #[arg(long)]
        no_runtime: bool,
        /// 슬라이드 메모를 빼고 내보냄 (HTML 주석과 내장 소스 JSON 모두)
        #[arg(long)]
        no_memos: bool,
        /// index.html, css/, js/, assets/ 로 나눈 웹사이트 zip 으로 내보냄
        #[arg(long)]
        zip: bool,
    },
    /// 문서를 다른 형식으로 변환 (예: 내보낸 HTML·PowerPoint → .sflow)
    Convert { input: PathBuf, output: PathBuf },
    /// 문서 요약 출력
    Info { input: PathBuf },
}

fn main() -> Result<()> {
    match Cli::parse().cmd {
        Cmd::New {
            output,
            sample: use_sample,
            title,
        } => {
            let mut doc = if use_sample {
                sample::demo()
            } else {
                Presentation::new(title.clone())
            };
            if !use_sample {
                doc.meta.title = title;
            }
            write_doc(&output, &doc, &MemoryAssets::default())?;
            println!("생성: {}", output.display());
        }
        Cmd::Export {
            input,
            output,
            no_source,
            no_runtime,
            no_memos,
            zip,
        } => {
            let (doc, assets) = read_doc(&input)?;
            let output = output.unwrap_or_else(|| input.with_extension(if zip { "zip" } else { "html" }));
            if output == input {
                bail!("입력과 출력 경로가 같습니다: {}", output.display());
            }
            let opts = ExportOptions {
                embed_source: !no_source,
                include_runtime: !no_runtime,
                include_memos: !no_memos,
                ..ExportOptions::default()
            };
            if zip {
                let files = site::render_site(&doc, &assets, &opts);
                let f = File::create(&output).with_context(|| format!("쓰기 실패: {}", output.display()))?;
                let w =
                    site::write_zip(&files, std::io::BufWriter::new(f)).with_context(|| format!("zip 쓰기 실패: {}", output.display()))?;
                w.into_inner()
                    .map_err(|e| e.into_error())
                    .with_context(|| format!("zip 쓰기 실패: {}", output.display()))?;
                println!(
                    "내보내기: {} ({} 슬라이드, 파일 {}개)",
                    output.display(),
                    doc.slides.len(),
                    files.len()
                );
                return Ok(());
            }
            let out = html::render_deck(&doc, &DataUriResolver(&assets), &opts);
            std::fs::write(&output, &out).with_context(|| format!("쓰기 실패: {}", output.display()))?;
            println!(
                "내보내기: {} ({} 슬라이드, {} KB)",
                output.display(),
                doc.slides.len(),
                out.len().div_ceil(1024)
            );
        }
        Cmd::Convert { input, output } => {
            if output == input {
                bail!("입력과 출력 경로가 같습니다: {}", output.display());
            }
            let (doc, assets) = read_doc(&input)?;
            write_doc(&output, &doc, &assets)?;
            println!("변환: {} → {}", input.display(), output.display());
        }
        Cmd::Info { input } => {
            let (doc, assets) = read_doc(&input)?;
            println!("제목: {}", doc.meta.title);
            println!(
                "스키마: v{}  크기: {}x{}",
                doc.meta.schema_version, doc.meta.size.width, doc.meta.size.height
            );
            println!(
                "슬라이드: {}  에셋: {} ({}개 로드됨)",
                doc.slides.len(),
                doc.assets.len(),
                assets.len()
            );
            for (i, s) in doc.slides.iter().enumerate() {
                let anims: usize = s.elements.iter().map(|e| e.animations.len()).sum();
                println!("  {:>2}. [{}] 요소 {}개, 애니메이션 {}개", i + 1, s.id, s.elements.len(), anims);
            }
        }
    }
    Ok(())
}

fn ext(path: &Path) -> String {
    path.extension().and_then(|e| e.to_str()).unwrap_or_default().to_ascii_lowercase()
}

fn read_doc(path: &Path) -> Result<(Presentation, MemoryAssets)> {
    let ctx = || format!("읽기 실패: {}", path.display());
    Ok(match ext(path).as_str() {
        "sflow" => sflow::load(BufReader::new(File::open(path).with_context(ctx)?)).with_context(ctx)?,
        "json" => (
            Presentation::from_json(&std::fs::read_to_string(path).with_context(ctx)?).with_context(ctx)?,
            MemoryAssets::default(),
        ),
        "html" | "htm" => import::html::import(&std::fs::read_to_string(path).with_context(ctx)?).with_context(ctx)?,
        "pptx" => import::pptx::import(&std::fs::read(path).with_context(ctx)?).with_context(ctx)?,
        other => bail!("지원하지 않는 입력 형식: .{other} (.sflow, .json, .html, .pptx)"),
    })
}

fn write_doc(path: &Path, doc: &Presentation, assets: &MemoryAssets) -> Result<()> {
    let ctx = || format!("쓰기 실패: {}", path.display());
    match ext(path).as_str() {
        "sflow" => sflow::save(File::create(path).with_context(ctx)?, doc, assets).with_context(ctx)?,
        "json" => {
            if !doc.assets.is_empty() {
                eprintln!("경고: .json 에는 에셋 바이트가 저장되지 않습니다. 에셋이 있으면 .sflow 를 쓰세요.");
            }
            std::fs::write(path, doc.to_json()?).with_context(ctx)?
        }
        other => bail!("지원하지 않는 출력 형식: .{other} (.sflow, .json)"),
    }
    Ok(())
}

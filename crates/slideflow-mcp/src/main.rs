//! `slideflow-mcp`: SlideFlow MCP 서버 (stdio).
//!
//! 표준 입력으로 줄 단위 JSON-RPC 메시지를 받고, 응답을 표준 출력에 한 줄씩 쓴다.
//! 로그는 표준 오류로만 쓴다 (표준 출력은 프로토콜 전용). 사용법: docs/MCP.md

use std::io::{BufRead, Write};

use slideflow_mcp::Server;

fn main() {
    let mut server = Server::new();
    let stdin = std::io::stdin();
    let mut stdout = std::io::stdout().lock();
    for line in stdin.lock().lines() {
        let line = match line {
            Ok(l) => l,
            Err(e) => {
                eprintln!("slideflow-mcp: 입력 읽기 실패: {e}");
                break;
            }
        };
        let line = line.trim_start_matches('\u{feff}');
        if line.trim().is_empty() {
            continue;
        }
        if let Some(reply) = server.handle_line(line)
            && writeln!(stdout, "{reply}").and_then(|_| stdout.flush()).is_err()
        {
            break;
        }
    }
}

//! SlideFlow MCP 서버 (Model Context Protocol, stdio 전송).
//!
//! AI 도구(Claude Desktop, Claude Code 등)가 `.sflow` 문서를 열고, 슬라이드·요소·애니메이션을
//! 고치고, 저장하고, 단일 HTML 로 내보낼 수 있게 한다. 모든 편집은 코어 [`Command`] 로
//! 적용되므로 앱과 같은 검증을 거치고 `undo`/`redo` 도 된다.
//!
//! 프로토콜: JSON-RPC 2.0, 메시지 하나당 한 줄. 구현한 메서드는 `initialize`, `ping`,
//! `tools/list`, `tools/call` 이고 알림(`notifications/*`)은 받기만 한다.
//!
//! [`Command`]: slideflow_core::Command

mod session;
mod tools;

use serde_json::{Value, json};

pub use session::Session;

/// 지원하는 MCP 프로토콜 버전 (최신이 앞).
pub const PROTOCOL_VERSIONS: &[&str] = &["2025-06-18", "2025-03-26", "2024-11-05"];

const PARSE_ERROR: i64 = -32700;
const INVALID_REQUEST: i64 = -32600;
const METHOD_NOT_FOUND: i64 = -32601;
const INVALID_PARAMS: i64 = -32602;

/// JSON-RPC 서버 상태 (열린 문서 하나).
#[derive(Default)]
pub struct Server {
    session: Session,
}

impl Server {
    pub fn new() -> Self {
        Self::default()
    }

    pub fn session(&self) -> &Session {
        &self.session
    }

    /// 한 줄(메시지 하나 또는 배치 배열)을 처리하고, 보낼 응답 줄을 돌려준다 (알림만 있으면 None).
    pub fn handle_line(&mut self, line: &str) -> Option<String> {
        let msg: Value = match serde_json::from_str(line) {
            Ok(v) => v,
            Err(e) => return Some(error_response(Value::Null, PARSE_ERROR, &format!("JSON 해석 실패: {e}")).to_string()),
        };
        match msg {
            Value::Array(items) => {
                let replies: Vec<Value> = items.into_iter().filter_map(|m| self.handle_message(m)).collect();
                (!replies.is_empty()).then(|| Value::Array(replies).to_string())
            }
            m => self.handle_message(m).map(|r| r.to_string()),
        }
    }

    /// 메시지 하나 처리. 요청이면 응답을, 알림·응답이면 None.
    pub fn handle_message(&mut self, msg: Value) -> Option<Value> {
        let Some(obj) = msg.as_object() else {
            return Some(error_response(Value::Null, INVALID_REQUEST, "메시지는 객체여야 합니다"));
        };
        let id = obj.get("id").cloned();
        let Some(method) = obj.get("method").and_then(Value::as_str) else {
            // 클라이언트가 보낸 응답 (서버는 요청을 보내지 않으므로 무시)
            return id.map(|id| error_response(id, INVALID_REQUEST, "method 가 없습니다"));
        };
        let params = obj.get("params").cloned().unwrap_or(Value::Null);
        let Some(id) = id else {
            // 알림: notifications/initialized, notifications/cancelled 등. 응답하지 않는다.
            return None;
        };
        Some(match self.dispatch(method, &params) {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err((code, message)) => error_response(id, code, &message),
        })
    }

    fn dispatch(&mut self, method: &str, params: &Value) -> Result<Value, (i64, String)> {
        match method {
            "initialize" => {
                let asked = params.get("protocolVersion").and_then(Value::as_str).unwrap_or("");
                let version = PROTOCOL_VERSIONS.iter().find(|v| **v == asked).unwrap_or(&PROTOCOL_VERSIONS[0]);
                Ok(json!({
                    "protocolVersion": version,
                    "capabilities": { "tools": { "listChanged": false } },
                    "serverInfo": { "name": "slideflow", "title": "SlideFlow", "version": env!("CARGO_PKG_VERSION") },
                    "instructions": tools::INSTRUCTIONS,
                }))
            }
            "ping" => Ok(json!({})),
            "tools/list" => Ok(json!({ "tools": tools::definitions() })),
            "tools/call" => {
                let name = params
                    .get("name")
                    .and_then(Value::as_str)
                    .ok_or((INVALID_PARAMS, "name 이 없습니다".to_string()))?;
                if !tools::exists(name) {
                    return Err((INVALID_PARAMS, format!("알 수 없는 도구: {name}")));
                }
                let args = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
                // 도구 실행 오류는 프로토콜 오류가 아니라 isError 결과로 돌려준다 (AI 가 읽고 고칠 수 있게).
                Ok(match tools::call(&mut self.session, name, &args) {
                    Ok(text) => json!({ "content": [{ "type": "text", "text": text }], "isError": false }),
                    Err(e) => json!({ "content": [{ "type": "text", "text": format!("오류: {e}") }], "isError": true }),
                })
            }
            other => Err((METHOD_NOT_FOUND, format!("지원하지 않는 메서드: {other}"))),
        }
    }
}

fn error_response(id: Value, code: i64, message: &str) -> Value {
    json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } })
}

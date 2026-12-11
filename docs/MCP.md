# SlideFlow MCP 서버

`slideflow-mcp` 는 [Model Context Protocol](https://modelcontextprotocol.io) 서버입니다. Claude Desktop, Claude Code 같은 MCP 클라이언트에 연결하면 AI 가 `.sflow` 발표 자료를 열고, 슬라이드·텍스트·도형·그림·애니메이션·전환을 넣고, 저장하고, 단일 HTML 로 내보낼 수 있습니다.

모든 편집은 SlideFlow 코어의 `Command` 로 이루어지므로 편집기 앱과 같은 규칙(되돌리기, 요소 id 관리, 파일 형식)을 그대로 따릅니다. 서버는 파일을 직접 다룹니다. 앱에서 같은 파일을 열어 둔 채 AI 가 저장하면 앱의 변경과 섞이지 않으니, AI 작업이 끝나면 앱에서 다시 여세요.

## 빌드

```powershell
cargo build -p slideflow-mcp --release
# 실행 파일: target\release\slideflow-mcp.exe
```

## 연결

### Claude Desktop

`claude_desktop_config.json` (설정 → 개발자 → 구성 편집) 에 추가합니다.

```json
{
  "mcpServers": {
    "slideflow": {
      "command": "C:\\path\\to\\slideflow\\target\\release\\slideflow-mcp.exe"
    }
  }
}
```

### Claude Code

```powershell
claude mcp add slideflow -- C:\path\to\slideflow\target\release\slideflow-mcp.exe
```

stdio(표준 입출력, 줄마다 JSON-RPC 메시지 하나)로 통신하는 다른 MCP 클라이언트에서도 같은 방식으로 쓸 수 있습니다. 로그는 표준 오류로 나갑니다.

## 도구

| 도구 | 하는 일 |
|---|---|
| `open_deck` | `.sflow` / `.json` / SlideFlow 가 내보낸 `.html` 열기, `create: true` 로 새 문서 (`sample: true` 면 데모) |
| `save_deck` | 저장 (`path` 를 주면 그 경로가 이후 기본 경로) |
| `export_html` | 브라우저에서 바로 발표할 수 있는 단일 HTML 로 내보내기 |
| `deck_summary` | 제목, 크기, 테마, 슬라이드별 요소 목록 |
| `get_slide`, `get_element` | 슬라이드·요소 자세히 (`full: true` 면 문서 JSON 그대로) |
| `add_slide` | 슬라이드 추가 (`title`/`body` 로 제목·글머리 기호 본문, `copyFrom` 으로 복제) |
| `delete_slide`, `move_slide` | 슬라이드 삭제·순서 바꾸기 |
| `add_text`, `add_shape`, `add_image` | 텍스트 상자, 도형(21가지), 그림 넣기 |
| `update_element`, `delete_element` | 위치·크기·회전, 채우기·투명도·모서리, 텍스트 내용·서식 고치기 / 삭제 |
| `set_animation` | 등장·퇴장·강조·`move-to` 애니메이션 더하기, 바꾸기, 지우기 |
| `set_transition`, `set_background`, `set_notes` | 화면 전환, 배경(색·그라디언트), 발표자 노트 (`slide: "all"` 가능) |
| `apply_commands` | 위 도구로 안 되는 편집을 코어 커맨드 JSON 으로 한 번에 (되돌리기 1단계) |
| `undo`, `redo` | 되돌리기, 다시 실행 |

슬라이드는 1부터 세는 번호나 id(`s1`)로, 요소는 id(`e3`)로 가리킵니다. 좌표는 슬라이드 픽셀(기본 1920×1080, 왼쪽 위 0,0)입니다.

저장하지 않은 변경이 있으면 다른 문서를 열기 전에 막습니다 (`discard: true` 로 버리고 열 수 있음). `.json` 저장은 그림이 없는 문서만 됩니다.

## 예시

> "slideflow 로 `C:\talks\launch.sflow` 를 새로 만들어서 제품 출시 발표 5장짜리를 짜 줘. 표지는 어두운 그라디언트 배경, 장마다 제목이 차례로 나타나게 하고 HTML 로도 내보내 줘."

AI 는 `open_deck(create)` → `add_slide` ×5 → `set_background` → `set_animation` → `save_deck` → `export_html` 순서로 부릅니다.

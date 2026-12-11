<div align="center">

<img src="src-tauri/icons/app-icon.svg" width="96" alt="SlideFlow 아이콘">

# SlideFlow

**슬라이드를 만들고, HTML 파일 하나로 내보내 브라우저에서 바로 발표하세요.**

[English](README.en.md) · [웹에서 써 보기](https://sdxmq.github.io/slideflow/app/) · [데모 보기](https://sdxmq.github.io/slideflow/demo/) · [설치 파일 받기](https://github.com/SDXMQ/slideflow/releases)

<img src="docs/media/demo-cover.png" width="420" alt="SlideFlow 로 내보낸 데모 덱 표지"> <img src="docs/media/demo-cards.png" width="420" alt="글래스 카드와 애니메이션이 있는 데모 슬라이드">

</div>

SlideFlow는 익숙한 리본 메뉴 방식의 데스크톱 프레젠테이션 편집기입니다. 만든 발표 자료는 **런타임까지 들어 있는 단일 HTML 파일**로 내보내져서, 설치 프로그램 없이 어느 브라우저에서나 열고 발표할 수 있습니다. 내보낸 HTML은 다시 SlideFlow로 열어 그대로 편집할 수도 있습니다.

## 특징

- **파일 하나로 끝나는 발표 자료**: 이미지, 글꼴 링크, 전환·애니메이션 런타임이 HTML 한 파일에 들어갑니다. 메일에 첨부하거나 웹에 올리면 끝입니다.
- **다시 열어 편집**: 내보낸 HTML 안에 원본 문서가 들어 있어 SlideFlow에서 열면 슬라이드, 텍스트, 애니메이션이 그대로 돌아옵니다.
- **익숙한 편집 화면**: 파일·홈·삽입·그리기·디자인·전환·애니메이션·슬라이드 쇼·보기 탭, 썸네일 목록, 노트, 눈금자와 스마트 안내선.
- **웹이라서 가능한 효과**: 오로라·별밤·색종이 같은 움직이는 배경, 3D 배경, 글자 단위 등장·타자기·숫자 카운트업, 키프레임과 이동 경로, 모프·정육면체 3D 전환. GPU가 없는 PC에서도 같은 모습으로 보이도록 WebGL 없이 만들었습니다.
- **가볍고 빠름**: Rust 코어와 Tauri 2로 만들었고, 효과를 쓰지 않은 문서는 내보낸 파일 크기가 늘지 않습니다. 이미지는 표시 크기에 맞춰 줄이고 WebP로 다시 압축합니다.
- **발표자 보기**: 현재·다음 슬라이드, 노트, 타이머.
- **안전한 편집**: 모든 편집은 되돌리기 가능하고, 1분마다 복구본을 따로 저장해 갑자기 꺼져도 다음 실행 때 되살릴 수 있습니다.

## 설치

[Releases](https://github.com/SDXMQ/slideflow/releases)에서 Windows 설치 파일(`.msi` 또는 `-setup.exe`)을 받아 실행하세요. 설치하면 `.sflow` 파일을 더블클릭해 바로 열 수 있습니다.

Windows 10/11 에 기본으로 들어 있는 WebView2 를 사용합니다.

## 직접 빌드하기

필요한 도구: [Rust](https://rustup.rs) 1.92 이상, [Node.js](https://nodejs.org) LTS, [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/)의 "C++를 사용한 데스크톱 개발" 워크로드.

```powershell
git clone https://github.com/SDXMQ/slideflow.git
cd slideflow
.\run.bat      # 개발 모드로 실행 (코드를 고치면 바로 반영)
.\build.bat    # 배포 빌드: target\release\bundle\ 에 설치 파일 생성
```

두 배치 파일 모두 필요한 도구가 있는지 먼저 확인하고, 없으면 설치 방법을 알려 줍니다.

명령줄 도구도 있습니다.

```powershell
cargo run -p slideflow-cli -- new deck.sflow --sample   # 데모 문서 만들기
cargo run -p slideflow-cli -- export deck.sflow          # deck.html 로 내보내기
```

AI 에이전트(Claude 등)가 발표 자료를 직접 만들고 고칠 수 있는 MCP 서버(`slideflow-mcp`)도 있습니다. 연결 방법은 [docs/MCP.md](docs/MCP.md)를 보세요.

## 라이선스

| 부분 | 라이선스 |
|---|---|
| 편집기 앱, 코어 (`src-tauri/`, `crates/`, `ui/`) | [GPL-3.0-or-later](LICENSE) |
| 내보낸 HTML에 들어가는 런타임 (`runtime/`) | [MIT](runtime/LICENSE) |

**SlideFlow로 만든 발표 자료는 여러분의 것입니다.** 내보낸 HTML에는 MIT 라이선스인 런타임만 들어가므로 GPL이 적용되지 않습니다. 회사 발표, 강의, 판매용 자료 등 어디에나 자유롭게 쓰고 배포하세요. 런타임 코드 맨 위의 저작권 주석만 남겨 두면 됩니다.

SlideFlow는 독립 오픈소스 프로젝트이며 Microsoft 와 관련이 없습니다. 아이콘은 [Lucide](https://lucide.dev)(ISC)를 사용합니다.

## 기여하기

버그 제보, 기능 제안, 풀 리퀘스트 모두 환영합니다. [CONTRIBUTING.md](CONTRIBUTING.md)를 먼저 읽어 주세요. 설계와 구조는 [docs/DESIGN.md](docs/DESIGN.md), 확장 API는 [docs/UI-API.md](docs/UI-API.md)에 정리되어 있습니다.

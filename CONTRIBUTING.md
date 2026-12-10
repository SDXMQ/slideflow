# 기여 안내 (Contributing)

SlideFlow에 관심 가져 주셔서 고맙습니다. 버그 제보, 기능 제안, 번역, 풀 리퀘스트 모두 환영합니다.
*English is welcome too — issues and PRs in either Korean or English are fine.*

## 시작하기

1. 저장소를 포크하고 클론합니다.
2. `run.bat` 으로 개발 모드를 실행합니다 (필요한 도구가 없으면 안내가 나옵니다).
3. 고칠 내용을 담은 브랜치를 만듭니다.

## 구조

| 경로 | 내용 |
|---|---|
| `crates/slideflow-core` | 문서 모델, 커맨드와 되돌리기, `.sflow` 저장, HTML 내보내기·가져오기 (Rust) |
| `crates/slideflow-cli` | 명령줄 도구 |
| `src-tauri` | 데스크톱 셸: 창, 파일 대화상자, IPC |
| `ui` | 편집기 화면 (React + TypeScript) |
| `runtime` | 내보낸 HTML 안에서 도는 발표 런타임 (MIT, 의존성 없음) |

자세한 설계는 [docs/DESIGN.md](docs/DESIGN.md), 리본 탭·작업 창·캔버스 레이어를 추가하는 방법은 [docs/UI-API.md](docs/UI-API.md)에 있습니다.

핵심 원칙 몇 가지:

- **문서의 원본은 Rust 코어 하나**입니다. 화면은 편집을 `Command` 로 코어에 보내고, 되돌리기는 코어가 합니다. 드래그 중의 임시 상태는 화면에만 두고 끝날 때 한 번만 커밋합니다.
- 저장 형식을 바꿀 때는 새 필드에 `#[serde(default)]` 를 달고, enum 변형은 끝에 추가해 예전 문서가 계속 열리게 합니다.
- `runtime/` 은 MIT 라 GPL 코드를 가져오면 안 됩니다. 외부 의존성도 넣지 않습니다.
- 다른 회사의 상표·아이콘·이름을 쓰지 않습니다. 아이콘은 Lucide 를 씁니다.

## 확인

풀 리퀘스트 전에 아래가 통과하는지 봐 주세요 (CI 에서도 같은 검사를 합니다).

```powershell
cargo test -p slideflow-core
cargo fmt --check
cd ui; npx tsc -b
```

화면을 바꿨다면 바뀐 모습의 스크린샷을 풀 리퀘스트에 붙여 주시면 리뷰가 빨라집니다.

## 커밋과 풀 리퀘스트

- 하나의 풀 리퀘스트에는 하나의 주제만 담아 주세요.
- 커밋 메시지는 `feat(범위): 설명`, `fix(범위): 설명` 처럼 씁니다. 한국어, 영어 모두 괜찮습니다.
- 기여한 코드는 해당 디렉터리의 라이선스(앱·코어는 GPL-3.0-or-later, `runtime/` 은 MIT)로 배포되는 데 동의하는 것으로 봅니다.

## 행동 강령

서로 존중해 주세요. 사람을 공격하거나 괴롭히는 글은 지우고, 반복되면 참여를 막습니다.

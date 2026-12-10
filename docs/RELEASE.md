# 릴리스 절차

1. 버전 올리기: `Cargo.toml` 의 `[workspace.package] version`, `src-tauri/tauri.conf.json` 의 `version`, `ui/package.json` 의 `version` 을 같은 값으로 맞춘다.
2. 로컬 확인: `build.bat` 으로 설치 파일을 만들어 설치하고, 새 문서 → 저장 → HTML 내보내기 → 내보낸 HTML 다시 열기를 한 번 해 본다.
3. 커밋하고 태그를 푸시한다.
   ```powershell
   git tag v0.1.0
   git push origin main v0.1.0
   ```
4. `Release` 워크플로가 Windows 설치 파일(`.msi`, `-setup.exe`)을 만들어 **초안 릴리스**에 올린다.
5. GitHub 의 Releases 에서 초안을 열어 아래 양식으로 노트를 쓰고 게시한다.

## 릴리스 노트 양식

```markdown
## SlideFlow v0.1.0

### 새 기능
- ...

### 고친 것
- ...

### 설치
- `SlideFlow_0.1.0_x64-setup.exe`: 관리자 권한 없이 내 계정에만 설치 (추천)
- `SlideFlow_0.1.0_x64_ko-KR.msi` / `_en-US.msi`: 회사 PC 일괄 배포용

코드 서명이 없어 처음 실행할 때 Windows SmartScreen 경고가 뜰 수 있습니다. "추가 정보 → 실행"을 누르면 됩니다.
```

## 코드 서명

지금은 서명하지 않는다. 내려받는 사람이 늘면 SmartScreen 경고를 없애기 위해 코드 서명 인증서(또는 Azure Trusted Signing)를 붙이고, `tauri.conf.json` 의 `bundle.windows.signCommand` 를 설정한다.

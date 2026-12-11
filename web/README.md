# web/ — SlideFlow 소개 페이지

GitHub Pages(`https://sdxmq.github.io/slideflow/`)에 올라가는 정적 소개 페이지입니다.
편집기를 웹에서 돌리지 않고, SlideFlow가 어떤 프로그램인지 보여 주는 데만 씁니다.

| 파일 | 내용 |
| --- | --- |
| `index.html` | 페이지 본문 (기능, 쓰는 순서, 내보낸 덱 미리보기, 프레젠테이션/프론트엔드 모드, 설치) |
| `style.css` | 스타일 (빌드 도구 없음) |
| `script.js` | 프레젠테이션/프론트엔드 모드 미리보기 전환 |
| `build.sh` | `_site/`로 모으기: 위 세 파일 + `docs/demo/` → `demo/`, `docs/media/` → `media/`, 앱 아이콘 → `icon.svg` |

## 로컬에서 보기

```bash
web/build.sh
python3 -m http.server -d _site 8000
# http://localhost:8000
```

## 배포

`main`에 이 폴더나 `docs/demo/`, `docs/media/`가 바뀌어 올라가면 `.github/workflows/pages.yml`이 배포합니다.
처음 한 번은 저장소 **Settings → Pages → Source**를 **GitHub Actions**로 바꿔야 합니다.

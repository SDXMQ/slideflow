# SlideFlow 개발 실행: 필수 도구 확인 → ui 패키지 설치 → npm run tauri dev
# run.bat 에서 호출된다. (cmd 배치 파일은 한글 처리 버그가 있어 본문은 PowerShell 로 둔다)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$Host.UI.RawUI.WindowTitle = 'SlideFlow 개발 실행'

function Ok($m)   { Write-Host "[확인] $m" -ForegroundColor Green }
function Bad($m)  { Write-Host "[없음] $m" -ForegroundColor Red }
function Hint($m) { Write-Host "       $m" }

Write-Host '============================================'
Write-Host '  SlideFlow 개발 모드 실행 (npm run tauri dev)'
Write-Host '============================================'
Write-Host ''

$fail = $false

# 1. Rust (cargo / rustc 1.92 이상)
if (-not (Get-Command cargo -ErrorAction SilentlyContinue) -or -not (Get-Command rustc -ErrorAction SilentlyContinue)) {
  Bad 'Rust(cargo)가 설치되어 있지 않습니다.'
  Hint 'https://rustup.rs 에서 rustup-init.exe 를 받아 설치한 뒤 이 창을 닫고 다시 실행하세요.'
  $fail = $true
} else {
  $ver = ((rustc --version) -split ' ')[1]
  $parts = $ver -split '\.'
  if ([int]$parts[0] -gt 1 -or ([int]$parts[0] -eq 1 -and [int]$parts[1] -ge 92)) {
    Ok "Rust $ver"
  } else {
    Write-Host "[오래됨] Rust $ver - 1.92 이상이 필요합니다." -ForegroundColor Yellow
    Hint '터미널에서  rustup update  를 실행하세요.'
    $fail = $true
  }
}

# 2. Node.js / npm
if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
  Bad 'Node.js 가 설치되어 있지 않습니다.'
  Hint 'https://nodejs.org 에서 LTS 버전을 설치한 뒤 이 창을 닫고 다시 실행하세요.'
  $fail = $true
} elseif (-not (Get-Command npm -ErrorAction SilentlyContinue)) {
  Bad 'npm 을 찾을 수 없습니다. Node.js 를 다시 설치하세요: https://nodejs.org'
  $fail = $true
} else {
  Ok "Node.js $(node --version)"
}

# 3. MSVC C++ 빌드 도구
$vswhere = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
$msvc = $null
if (Test-Path $vswhere) {
  $msvc = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
}
if ($msvc) {
  Ok 'MSVC 빌드 도구'
} else {
  Bad 'MSVC C++ 빌드 도구를 찾지 못했습니다.'
  Hint 'https://visualstudio.microsoft.com/visual-cpp-build-tools/ 에서 Build Tools 를 받아'
  Hint '"C++를 사용한 데스크톱 개발" 워크로드를 선택해 설치하세요.'
  $fail = $true
}

Write-Host ''
if ($fail) {
  Write-Host '필요한 도구가 없어 실행을 멈춥니다. 위 안내대로 설치한 뒤 다시 실행하세요.' -ForegroundColor Red
  Write-Host '(WebView2 런타임은 Windows 10/11 에 기본 포함되어 있습니다.)'
  exit 1
}

# 4. ui 패키지 설치
if (-not (Test-Path 'ui\node_modules')) {
  Write-Host 'ui 패키지를 설치합니다 (npm install)...'
  Push-Location ui
  npm install
  $code = $LASTEXITCODE
  Pop-Location
  if ($code -ne 0) {
    Write-Host 'npm install 에 실패했습니다. 위 오류를 확인하세요.' -ForegroundColor Red
    exit 1
  }
}

# 5. 실행
Write-Host ''
Write-Host 'SlideFlow 를 실행합니다. 첫 실행은 Rust 컴파일 때문에 몇 분 걸릴 수 있습니다.'
Write-Host '종료하려면 앱 창을 닫거나 이 창에서 Ctrl+C 를 누르세요.'
Write-Host ''
Push-Location ui
npm run tauri dev
$code = $LASTEXITCODE
Pop-Location
if ($code -ne 0) {
  Write-Host ''
  Write-Host "실행 중 오류가 발생했습니다 (코드 $code). 위 메시지를 확인하세요." -ForegroundColor Red
}
exit $code

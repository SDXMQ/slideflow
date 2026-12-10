# SlideFlow 공통 준비: 필수 도구 확인(Rust 1.92+, Node.js, MSVC) → ui 패키지 설치.
# run.ps1 / build.ps1 이 점 소싱(. "$PSScriptRoot\prereq.ps1")한다. 실패하면 exit 1.
function Ok($m)   { Write-Host "[확인] $m" -ForegroundColor Green }
function Bad($m)  { Write-Host "[없음] $m" -ForegroundColor Red }
function Hint($m) { Write-Host "       $m" }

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

# 4. ui 패키지 설치 (없을 때만)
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


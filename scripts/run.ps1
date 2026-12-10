# SlideFlow 개발 실행: 필수 도구 확인 → ui 패키지 설치 → npm run tauri dev
# run.bat 에서 호출된다. (cmd 배치 파일은 한글 처리 버그가 있어 본문은 PowerShell 로 둔다)
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$Host.UI.RawUI.WindowTitle = 'SlideFlow 개발 실행'

Write-Host '============================================'
Write-Host '  SlideFlow 개발 모드 실행 (npm run tauri dev)'
Write-Host '============================================'
Write-Host ''

. "$PSScriptRoot\prereq.ps1"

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

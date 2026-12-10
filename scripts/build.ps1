# SlideFlow 배포 빌드: 필수 도구 확인 → ui 패키지 설치 → npm run tauri build
# build.bat 에서 호출된다. 결과: target\release\slideflow-app.exe, target\release\bundle\(msi|nsis)\
$ErrorActionPreference = 'Continue'
[Console]::OutputEncoding = [Text.Encoding]::UTF8
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root
$Host.UI.RawUI.WindowTitle = 'SlideFlow 배포 빌드'

Write-Host '============================================'
Write-Host '  SlideFlow 배포 빌드 (npm run tauri build)'
Write-Host '============================================'
Write-Host ''

. "$PSScriptRoot\prereq.ps1"

Write-Host ''
Write-Host '배포용으로 빌드합니다. 처음에는 최적화 컴파일과 설치 파일 도구(WiX, NSIS) 내려받기 때문에 10분 넘게 걸릴 수 있습니다.'
Write-Host ''
Push-Location ui
npm run tauri build
$code = $LASTEXITCODE
Pop-Location
Write-Host ''
if ($code -ne 0) {
  Write-Host "빌드 중 오류가 발생했습니다 (코드 $code). 위 메시지를 확인하세요." -ForegroundColor Red
  exit $code
}
$bundle = Join-Path $root 'target\release\bundle'
Write-Host '빌드가 끝났습니다.' -ForegroundColor Green
Write-Host "  실행 파일 : $(Join-Path $root 'target\release\slideflow-app.exe')"
Get-ChildItem -Path $bundle -Recurse -Include *.msi, *-setup.exe -ErrorAction SilentlyContinue | ForEach-Object {
  Write-Host "  설치 파일 : $($_.FullName)"
}
if (Test-Path $bundle) { Start-Process explorer.exe $bundle }
exit 0

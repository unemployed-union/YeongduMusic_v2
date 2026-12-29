$ErrorActionPreference = "Stop"

$ninjaDir = "$env:LOCALAPPDATA\Android\Sdk\cmake\3.22.1\bin"
$ninjaExe = Join-Path $ninjaDir "ninja.exe"
$backup = Join-Path $ninjaDir "ninja.exe.bak"

$tempDir = Join-Path $env:TEMP ("ninja-update-" + [guid]::NewGuid())
$zipPath = Join-Path $tempDir "ninja-win.zip"

if (!(Test-Path $ninjaExe)) {
    throw "기존 Ninja를 찾을 수 없습니다: $ninjaExe"
}

New-Item -ItemType Directory -Path $tempDir | Out-Null

# 현재 버전 확인
Write-Host "기존 Ninja 버전:"
& $ninjaExe --version

# 공식 GitHub에서 다운로드
Invoke-WebRequest `
    -Uri "https://github.com/ninja-build/ninja/releases/download/v1.13.2/ninja-win.zip" `
    -OutFile $zipPath

# 압축 해제
Expand-Archive -Path $zipPath -DestinationPath $tempDir -Force

$newNinja = Join-Path $tempDir "ninja.exe"

if (!(Test-Path $newNinja)) {
    throw "다운로드한 Ninja 실행 파일이 없습니다."
}

# 기존 실행 파일 백업
if (!(Test-Path $backup)) {
    Copy-Item $ninjaExe $backup
}

# 새로운 실행 파일로 교체
Copy-Item $newNinja $ninjaExe -Force

# 임시 파일 정리
Remove-Item $tempDir -Recurse -Force

# 업데이트 결과 확인
Write-Host "업데이트된 Ninja 버전:"
& $ninjaExe --version
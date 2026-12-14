# OpenAI API 키를 Google Secret Manager(프로젝트 kg-kyg-tomatok)에 올립니다.
#   powershell -ExecutionPolicy Bypass -File scripts\set-openai-secret.ps1
# - 키는 functions\.secret.local 의 OPENAI_API_KEY 에서 읽고, 화면에 출력하지 않습니다.
# - Blaze 요금제가 필요합니다(Secret Manager API). 처음 실행 시 CLI가 API를 켭니다.
# - 올린 뒤: firebase deploy --project kg-kyg-tomatok --only functions
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
$secretFile = Join-Path $root 'functions\.secret.local'
if (-not (Test-Path $secretFile)) { throw "functions\.secret.local 이 없습니다. .secret.local.example 을 복사해 OPENAI_API_KEY 를 채워 주세요." }

$line = Get-Content -LiteralPath $secretFile -Encoding UTF8 | Where-Object { $_ -match '^OPENAI_API_KEY=' } | Select-Object -First 1
if (-not $line) { throw "functions\.secret.local 에 OPENAI_API_KEY= 줄이 없습니다." }
$key = $line.Substring('OPENAI_API_KEY='.Length).Trim()
if (-not $key.StartsWith('sk-')) { throw "OPENAI_API_KEY 값이 sk- 로 시작하지 않습니다." }

# 줄바꿈 없이 임시 파일에 써서 넘기고 곧바로 지웁니다(파이프는 줄바꿈이 붙을 수 있음)
$tmp = Join-Path ([IO.Path]::GetTempPath()) ([IO.Path]::GetRandomFileName())
try {
  [IO.File]::WriteAllText($tmp, $key, (New-Object System.Text.UTF8Encoding($false)))
  firebase functions:secrets:set OPENAI_API_KEY --project kg-kyg-tomatok --data-file $tmp --non-interactive
  if ($LASTEXITCODE -ne 0) { throw "secrets:set 실패 (종료 코드 $LASTEXITCODE)" }
  Write-Host "OK: OPENAI_API_KEY 를 Secret Manager에 올렸습니다. 이제 functions 를 배포하세요."
} finally {
  if (Test-Path $tmp) { Remove-Item -LiteralPath $tmp -Force }
  $key = $null
}

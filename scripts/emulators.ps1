# tomatok 로컬 에뮬레이터 실행 (Auth · Firestore(이름 있는 DB kg-kyg-tomatok) · Storage · Functions)
#   powershell -ExecutionPolicy Bypass -File scripts\emulators.ps1
# 다른 창에서: npm --prefix web run dev:emu  → http://localhost:5173
# 테스트 계정: scripts\emulator-test-accounts.json (에뮬레이터 재시작 시 사라지므로 회원가입부터 다시)
$ErrorActionPreference = 'Stop'

# 무료 Eclipse Temurin 21 (사용자 폴더에 압축 해제, 시스템 설정 변경 없음)
$jdk = Join-Path $HOME 'tools\jdk-21'
if (-not (Test-Path (Join-Path $jdk 'bin\java.exe'))) {
  throw "Java가 없습니다: $jdk  (https://adoptium.net 에서 Temurin 21 JDK zip을 받아 이 경로에 풀어 주세요)"
}
$env:JAVA_HOME = $jdk
$env:Path = (Join-Path $jdk 'bin') + ';' + $env:Path

# 일부 환경에서 Firestore 에뮬레이터가 "Unable to establish loopback connection"으로 죽는 문제 회피:
# JDK 내부 파이프용 임시 폴더를 짧은 경로로 지정
$tmp = Join-Path $HOME 'tools\jtmp'
New-Item -ItemType Directory -Force $tmp | Out-Null
$env:JAVA_TOOL_OPTIONS = "-Djdk.net.unixdomain.tmpdir=$tmp -Djava.io.tmpdir=$tmp"

Set-Location (Split-Path $PSScriptRoot -Parent)
npm --prefix functions run build
firebase emulators:start --project kg-kyg-tomatok --only auth,firestore,storage,functions

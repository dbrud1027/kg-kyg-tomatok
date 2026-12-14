# 리버스 엔지니어링 보고서 (REA)

- 작성일: 2026-12-10
- 도구: [REA](https://github.com/morluto/rea) `rea-agents` 7.1.0 (CLI)
- 원칙: **정적 분석만** 수행했습니다. 설치 파일은 실행하지 않았고, 분석용 사본은 별도 폴더에 격리했습니다. 결과물에는 카카오의 코드·에셋·문구를 옮기지 않았습니다.

## 1. REA 설치와 Claude 연결

```powershell
npm install -g rea-agents@latest
rea setup --client claude_code --skill-client claude_code --skill --yes
rea doctor
```

- MCP 서버가 `~/.claude.json`에 등록되었습니다 (기존 파일은 `.claude.json.rea.backup`으로 백업).
- 스킬은 `~/.claude/skills/reverse-engineer-anything`에 설치되었습니다.
- `rea doctor` 결과: `registration:claude_code` 정상, 스킬 정렬 정상.
- MCP 도구는 **Claude Code를 다시 시작한 뒤** 세션에 나타납니다. 이번 세션에서는 같은 기능을 CLI로 사용했습니다.
- 이 PC에는 Ghidra / IDA / Java가 없습니다. 그래서 네이티브 디컴파일(`rea inspect`)은 `provider_unavailable`로 동작하지 않았고, 엔진 없이 쓸 수 있는 PE 도구와 7-Zip 추출로 대신했습니다.

## 2. 대상 A: `KakaoTalk_Setup.exe` (사용자 제공)

| 항목 | 결과 | REA Evidence |
|---|---|---|
| 파일 | PE x86, SHA-256 `75be4e9c…46815ffa` | 모든 항목 공통 |
| 서명 | Kakao Corp. 코드 서명(DigiCert 체인). 서명 구조만 파싱했고 신뢰 검증은 하지 않음 | `ev_a1d961f4…` (inspect_pe_certificates) |
| 리소스 / 임포트 | NSIS 표준 스텁 구성 | `ev_a919d8e7…` (resources), `ev_6edc9ac6…` (imports) |
| 오버레이 | 약 90.7MB, Nullsoft(NSIS) 마커 | `ev_8d0e5dc3…` (inspect_pe_overlay) |
| 아티팩트 | NSIS 아카이브, 파일 342개 | `ev_5448e324…` (inspect_artifact) |

### 추출해서 알게 된 구조
- 본체는 **Qt 6 / QML 앱**(`bin/KakaoTalkUI.exe`)입니다. Qt6 런타임과 QML 모듈 폴더가 함께 들어 있습니다.
- `version.info`는 서명된 JWT 형태의 파일 해시 목록입니다 (업데이트 무결성 검증용으로 추정).
- QML `qmldir` 매니페스트에서 **95개 UI 모듈**, 약 1,000개 컴포넌트 이름을 얻었습니다. 기능 지도로 쓴 주요 모듈은 다음과 같습니다.
  - 메인 탭: `onlineMain.friendTab`, `onlineMain.chatTab`, `onlineMain.moreTab`
  - 친구: `addFriend`(전화번호 / ID로 추가), `birthdayFriendList`, `updatedFriendList`, `friendInfo`, `multiProfile`, `editProfile`
  - 채팅: `chat.content`(말풍선 팩토리), `chat.content.reaction`(공감), `chat.content.sharpSearch`, `chat.content.moim`(투표·일정·퀴즈), `chat.thread`(답장 스레드), `chat.search`, `chat.memberList`, `chat.chatRoomSetting`, `chat.dragForward`, `chat.longMessage`, `chat.markdownViewer`, `chat.media`, `chat.notification`, `chat.suggest`, `spoiler`
  - 목록: `chatroomFolder`(채팅 폴더), `uicomponent.chatRoomList`(+ 메뉴), `forwardList`, `selectFriendList`
  - 기타: `drawer`(채팅방 서랍), `emoticon`, `uicomponent.mediaFrame`(사진 뷰어), `uicomponent.talkCalendar`, `teamchat`, `vox`(통화), `wallet`
- 원본 목록: 스크래치 폴더 `rea_work/qml_types.txt`, `rea_work/nsis_list.txt`.

### tomatok에 반영한 것 (이름에서 기능만 참고, 구현은 새로 작성)
친구 탭 섹션 구성, ID로 친구 추가, 채팅 폴더, 채팅방 서랍, 공감, 답장, 대화 검색, 전달, 투표, 공지, 사진 뷰어, 멀티 선택 편집.
통화(vox), 지갑, 쇼핑, 오픈채팅, 이모티콘 스토어는 범위 밖이라 제외했습니다.

## 3. 대상 B: `https://www.kakaocorp.com/page/service/all`

| 항목 | 결과 | REA Evidence |
|---|---|---|
| 웹 번들 | 스크립트 8개, 라우트 25개, 데이터 API 엔드포인트 0개 (정적 소개 페이지) | `ev_96f4d86d…` (inspect_analysis_view) |
| 페이지 텍스트 | 카카오 서비스 디렉터리와 카카오톡 소개·다운로드 페이지 | `rea_work/page_text.json` |

- 이 페이지는 서비스 목록과 소개 문구만 있는 홍보용 페이지라, 기능 근거는 대상 A와 공개 자료 조사에서 얻었습니다.

## 4. 공개 자료 조사 (확인 / 추정 구분)

카카오 고객센터, 카카오 보도자료, 주요 언론 기사를 근거로 했습니다. 원문은 의역했습니다. 전체 노트는 스크래치 폴더 `kakaotalk_feature_research.md`에 있습니다.

| 규칙 | tomatok 값 | 근거 수준 |
|---|---|---|
| 메시지 수정 / 모두에게서 삭제 가능 시간 | 24시간 | 확인 |
| 삭제된 메시지 표시 | "메시지가 삭제되었습니다." 한 줄 | 확인 |
| 수정 표시 | "수정됨" 라벨 | 확인 |
| 공감 | 카카오: 6종 → 114종(2026-05), 1인 한 번에 최대 6개(2026-11). tomatok: 기본 6종 + 1인 최대 6개로 단순화 | 확인 / 종류 수는 단순화 |
| 안 읽은 사람 수 표시 | 숫자, 99 초과는 99+ | 확인 (카카오는 그룹방에서 99까지만 표시) |
| 사진 묶어 보내기 | 한 번에 최대 120장, 말풍선당 30장, 3열 그리드 | 확인 / 그리드 규칙은 추정 |
| @멘션 | 그룹방에서만 사람 멘션. 1:1에서는 `@토마토`(AI 호출)만 제공하는 tomatok 확장 | 확인 |
| 1:1에서 초대 | 기존 대화는 두고 새 그룹방 생성 | 확인 |
| 채팅 폴더 | 전체 / 안읽음 + 사용자 폴더 | 확인 |
| 친구 탭 섹션 | 내 프로필 → 업데이트 → 생일 → 즐겨찾기 → 전체 | 섹션 확인 / 순서 추정 |
| 투표 | 제목 50자, 항목 20자 | 추정 |
| 입력 중 표시 | 카카오는 실험실 옵션. tomatok은 기본 켜짐 | 확인 |

## 5. 확인하지 못한 부분과 처리 방법

- **네이티브 로직**(메시지 동기화 프로토콜, 암호화 등): 디컴파일 엔진이 없어 분석하지 않았습니다. tomatok은 Firestore 실시간 구독으로 독자 구현했으므로 필요하지 않습니다.
- **정확한 픽셀 레이아웃**: 공개 스크린샷 관찰을 바탕으로 비율만 참고하고, 색·아이콘·간격은 tomatok 토큰으로 새로 정했습니다.
- 더 깊은 분석이 필요하면: Ghidra 또는 IDA를 설치하고 Claude Code를 재시작한 뒤 REA MCP의 `open_binary` → `inspect`를 사용할 수 있습니다.

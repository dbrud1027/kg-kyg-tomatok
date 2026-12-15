# tomatok 아키텍처 & 데이터 계약 (Firebase 기준)

> 이 문서는 웹(`web/`)과 Cloud Functions(`functions/`)가 공유하는 **계약(contract)** 입니다.
> 필드명을 바꿀 때는 양쪽과 `firestore.rules` / `storage.rules`를 함께 수정하세요.

## 1. 스택

| 레이어 | 기술 | 배포 대상 |
|---|---|---|
| 프론트엔드 | React 19 + Vite + TypeScript (SPA, CSS 변수 기반 디자인 토큰) | Firebase Hosting (`web/dist`) |
| 인증 | Firebase Auth (이메일/비밀번호, Google) | — |
| 데이터 | Cloud Firestore (실시간 `onSnapshot`). 채팅 데이터는 이름 있는 DB `kg-kyg-tomatok`, `(default)` DB에는 Storage 규칙용 방 멤버 복사본만 | `firestore.rules`, `firestore.indexes.json`, `firestore.default.rules` |
| 파일 | Cloud Storage for Firebase (채팅 이미지, 프로필, AI 결과) | `storage.rules` |
| AI 서버 | Cloud Functions for Firebase v2 (Node 22, TypeScript, OpenAI SDK) | `functions/` |
| 비밀값 | `OPENAI_API_KEY` → Google Secret Manager (`defineSecret`, 이 키를 쓰는 함수 실행 시에만 주입). 로컬 에뮬레이터·하네스는 `functions/.secret.local` | — |

- AI 기능(Functions)은 외부 API 호출이 필요하므로 **Blaze(종량제) 요금제**가 필요합니다.
- 메신저 기본 기능(친구/채팅/프로필)은 클라이언트 SDK + 보안 규칙만으로 동작합니다. 채팅 사진 업로드만 방 멤버 복사본을 맞추는 Functions(`syncRoomMembers`, `ensureRoomMembers`)에 기대요(§3-1).
- `web/.env`의 `VITE_DEMO_MODE=true`이면 Firebase 없이 브라우저 메모리 백엔드로 전체 UI를 미리볼 수 있습니다.

## 2. Firestore 스키마

### `users/{uid}` — 공개 프로필 (로그인 사용자 누구나 읽기)
```ts
{
  uid: string;
  displayName: string;          // 1~20자
  tomatokId: string;            // 친구 검색용 고유 ID, ^[a-z0-9_.]{4,20}$
  photoURL: string | null;
  bgURL: string | null;         // 프로필 배경 이미지
  bgColor: 'tomato' | 'peach' | 'lemon' | 'mint';
  statusMessage: string;        // 0~60자
  birthday: string | null;      // 'MM-DD'
  createdAt: Timestamp;
  profileUpdatedAt: Timestamp;  // '업데이트한 프로필' 섹션에 사용
}
```
- 이메일/전화번호는 공개 프로필에 저장하지 않습니다(개인정보 최소화). 친구 추가는 `tomatokId`로만 검색합니다.

### `tomatokIds/{id}` → `{ uid }` — ID 중복 방지 (트랜잭션으로 생성)

### `users/{uid}/friends/{friendUid}` — 내 친구 목록 (본인만 읽기/쓰기, 서버가 반대쪽을 채워 서로 친구가 됨)
```ts
{ uid: string; favorite: boolean; hidden: boolean; blocked: boolean; addedAt: Timestamp;
  addedBack?: true }   // 상대가 나를 추가해서 서버가 자동으로 넣은 항목
```
- 클라이언트는 자기 목록에만 씁니다(규칙 그대로). 반대쪽은 Functions가 Admin SDK로 만듭니다.
  - `mirrorFriend` (Firestore 트리거, 이름 있는 DB `users/{uid}/friends/{friendUid}`): 새 항목이 생기면 상대 목록에 나를 추가. 상대 문서가 없거나, 이미 항목이 있거나(숨김·차단 포함 — 상대 설정을 덮어쓰지 않음), 자기 자신·토마토면 건너뜀. 트랜잭션으로 중복 생성 방지.
  - `syncFriends` (콜러블, 로그인 때 웹이 호출): 예전에 한쪽만 추가된 관계를 양방향으로 채움. 나에게 들어온 항목은 `collectionGroup('friends').where('uid','==',me)`로 찾음(필드 오버라이드 인덱스 `friends.uid`). 최대 300건.
  - 내가 숨김·차단한 상대의 항목은 반대쪽으로 복제하지 않습니다.

### `users/{uid}/roomPrefs/{roomId}` — 채팅방 개인 설정 (본인만)
```ts
{ pinned: boolean; pinnedAt: Timestamp | null; muted: boolean; hidden: boolean; clearedAt: Timestamp | null }
```
- 1:1 방 "나가기" = `hidden: true, clearedAt: now` (이전 대화 숨김, 새 메시지 오면 다시 표시)
- 그룹 방 "나가기" = `rooms.members`에서 본인 제거 + 시스템 메시지

### `rooms/{roomId}`
```ts
{
  type: 'direct' | 'group' | 'ai' | 'self';
  members: string[];                 // uid 배열. ai 방은 [uid, 'tomato']
  name: string | null;               // 그룹 방 이름(없으면 멤버 이름 나열)
  createdBy: string;
  createdAt: Timestamp;
  lastMessage: { text: string; type: MessageType; senderId: string; createdAt: Timestamp } | null;
  lastMessageAt: Timestamp;          // 채팅 목록 정렬 기준
  reads: Record<uid, Timestamp>;     // 멤버별 마지막 읽은 시각 → 말풍선 옆 안읽음 숫자 계산
  unread: Record<uid, number>;       // 멤버별 안읽은 메시지 수 → 채팅 목록 배지
  notice: { messageId: string; text: string; senderId: string; createdAt: Timestamp } | null;
  typing: Record<uid, Timestamp>;    // 입력 중 표시(4초 이내만 유효)
}
```
- 방 ID 규칙: 1:1 `dm_{작은uid}_{큰uid}`, 나와의 채팅 `me_{uid}`, 토마토 AI `ai_{uid}`, 그룹은 자동 ID.

### `rooms/{roomId}/messages/{messageId}`
```ts
type MessageType = 'text' | 'images' | 'video' | 'ai_image' | 'emoticon' | 'system' | 'poll';
{
  senderId: string;                  // 'tomato' = AI 봇, 'system' = 시스템
  type: MessageType;
  text: string;                      // images·video·emoticon: 캡션(선택), system: 안내문, poll: 질문
  emoticon?: { pack: string; id: string };   // emoticon: 'tomato' 팩의 smile|sad|angry|excited|tired|despair (그림은 web/public/emoticons/{pack}/{id}.webp)
  links?: {                          // 토마토 답변의 링크 미리보기 (서버만 씀, 클라이언트 생성 금지 — 규칙)
    url: string; title: string; description: string; image: string | null; siteName: string;
  }[];                               // 최대 4개. 본문에서는 주소를 빼고 카드로 표시
  images?: { url: string; path: string; w: number; h: number }[];   // 묶어보내기 최대 30장
  video?: {                          // 동영상 1개 = 메시지 1개, 원본 그대로(100MB 미만)
    url: string; path: string; w: number; h: number;   // 해상도 측정 실패 시 0
    duration: number; size: number; contentType: string;
    poster: { url: string; path: string } | null;      // 첫 장면(브라우저가 코덱을 못 읽으면 null)
  };
  ai?: {
    mode: 'generate' | 'edit';
    prompt: string;                  // 사용자가 입력한 원문
    finalPrompt: string;             // 하네스가 설계한 최종 프롬프트
    style: string;                   // 스타일 프리셋 id
    size: string;                    // 예: '1024x1024'
    score: number | null;            // 품질 게이트 점수(0~100)
    model: string;
  };
  replyTo?: { id: string; senderId: string; text: string; type: MessageType } | null;
  mentions?: string[];
  reactions?: Record<emoji, string[]>;  // 공감: 이모지 → uid[]
  poll?: { options: { id: string; text: string }[]; votes: Record<uid, string[]>; multi: boolean; closed: boolean };
  edited?: boolean; editedAt?: Timestamp;
  deleted?: boolean;                 // 모두에게서 삭제
  hiddenFor?: string[];              // 나에게서 삭제
  clientId: string;                  // 낙관적 UI 중복 제거용
  via?: 'lounge';                    // 그룹 라운지에서 보낸 말(규칙: 그룹 방에서만, 이 값만)
  createdAt: Timestamp;
}
```
- 말풍선 안읽음 숫자 = `members` 중 (발신자 제외) `reads[uid] < createdAt` 인 인원 수. 0이면 숨김.
- 메시지 전송 시 클라이언트가 batch로 `messages` 추가 + `rooms.lastMessage/lastMessageAt/unread.{다른멤버} += 1` 갱신.
- 방을 열면 `reads.{me} = now`, `unread.{me} = 0`.
- 수정/모두에게서 삭제는 발신 후 24시간 이내(클라이언트 정책).

### `rooms/{roomId}/lounge/{uid}` — 그룹 라운지 캐릭터 위치
```ts
{ x: number; y: number;              // 맵 그림 픽셀(1536×1024) 기준 발밑 위치 (규칙 0~4000)
  vx: number; vy: number;            // 초당 이동량(규칙 ±600) — 받는 쪽이 최대 0.6초까지 이어 그림
  dir: 'left' | 'right';             // 옆모습 방향
  at: Timestamp;                     // 반드시 serverTimestamp (규칙: request.time)
  emote?: { k: 'wave'; to: string; n: number } }  // 마지막 인사(Space): 받는 사람 uid, 보낼 때마다 바뀌는 정수 번호
```
- 그룹 방 멤버만 읽기, 본인 문서만 쓰기·지우기, 위 7개 필드만(`emote` 는 있을 때 모양 검사).
- 위치는 `setDoc(merge)` 로 써서 마지막 인사가 지워지지 않게, 인사는 `updateDoc({ emote, at })`. 받는 쪽은 `emote.n` 이 바뀐 것만 보여 주고, 처음 본 사람의 지난 인사는 무시. 서로 4초 안(이 기기 시계 기준)에 인사하면 하이파이브 — 판단은 각 화면이 따로(`recordGreet`), 서버에 따로 저장하지 않음.
- 화면: 그룹 방(`features/chat/ChatRoom.tsx`)은 `features/lounge/Lounge.tsx` 가 방 화면(`.room-body`) 전체를 채우는 기본 화면이고, 채팅(메시지 목록 + 입력창)은 `features/chat/ChatWindow.tsx` 의 떠 있는 창 안에 늘 붙어 있음 — 닫으면 숨기기만 해서(`inert`) 쓰던 글·스크롤이 남음. 열림 = 주소 `?chat=1`(열 때 기록을 하나 쌓아 뒤로 가기로 닫힘), 창 자리·크기 = localStorage `tomatok-chat-window`(방 화면 안·아래 말하기 칸 위로 맞춤: `lib/lounge.ts` 의 `defaultChatWindow`·`clampChatWindow`), 방 화면 폭 480px 미만이면 꽉 채움. 채팅 버튼 배지 = 창이 닫혀 있는 동안 온 남의 메시지 수(화면에서만 셈, 읽음 처리와는 따로). 1:1·AI·나와의 채팅 방은 라운지 없이 채팅만.
- 움직이는 동안 0.35초, 가만히 있으면 15초마다 쓰고, 45초 넘게 소식이 없으면 화면에서 뺌. 나가면(화면 닫기·`pagehide`) 문서 삭제.
- 라운지에서 하는 말은 이 문서가 아니라 일반 메시지(`via: 'lounge'`)라 채팅 기록·안읽음·데스크톱 알림이 그대로 동작.
- 맵의 못 지나가는 곳(집·나무·분수 등)은 `web/src/lib/lounge.ts` 의 사각형 목록(클라이언트만 확인, 서버는 좌표 범위만 검사).
- 배경음악 `web/src/lib/loungeBgm.ts`: 악보(멜로디·화음)를 소리 이벤트 목록으로 바꾼 뒤 0.15초마다 0.6초 앞까지 `AudioContext` 시간에 맞춰 예약(오르골=사인파+4배 배음+메아리, 마림바, 세모파 베이스, 잡음 셰이커). 끄거나 탭이 가려지면 0.4초 줄인 뒤 `suspend`, 나가면 `close`. 서버·Firestore 와 무관, 설정은 localStorage `tomatok-lounge-bgm`.

## 3. Storage 경로
| 경로 | 용도 | 쓰기 권한 |
|---|---|---|
| `users/{uid}/profile/*` | 프로필/배경 이미지 | 본인 |
| `users/{uid}/ai-src/*` | AI 수정용 원본/마스크 업로드 | 본인 |
| `rooms/{roomId}/{uid}/*` | 채팅 사진(묶어보내기, 25MB 미만)·동영상(`video/*`, 100MB 미만)과 동영상 포스터(`*_poster.webp`) | 방 멤버 |
| `rooms/{roomId}/ai/*` | AI 생성/수정 결과 (Functions가 Admin SDK로 저장) | Functions |

### 3-1. 방 멤버 확인 — `(default)` DB의 `roomMembers/{roomId}`
Storage 보안 규칙의 `firestore.get()`은 **`(default)` Firestore DB만** 읽을 수 있습니다(Firebase 제약). 채팅 데이터는 이름 있는 DB에 있으므로 멤버 명단을 복사해 둡니다.

| 구성 | 하는 일 |
|---|---|
| `roomMembers/{roomId}` = `{ members: string[], updatedAt }` | `(default)` DB. `storage.rules`의 `isRoomMember()`가 읽음. 앱은 접근 불가(`firestore.default.rules` 전부 거부) |
| `syncRoomMembers` (Firestore 트리거, `rooms/{roomId}` on `kg-kyg-tomatok`) | 방 생성·삭제·멤버 변경 때만 원본을 다시 읽어 복사본 갱신(메시지·읽음 표시는 건너뜀) |
| `ensureRoomMembers` (콜러블 `{ roomId }`) | 업로드가 `storage/unauthorized`로 거부되면 앱이 한 번 호출 → 원본에서 멤버인지 확인 후 복사본을 채움 → 앱이 한 번 다시 업로드. 예전 방·방금 만든 방 대비 |

## 4. Callable Functions 계약 (`asia-northeast3`)

모든 함수는 `onCall` + 인증 필수 + 방 멤버십 검증. 클라이언트는 `httpsCallable(..., { timeout: 540_000 })`를 쓰고, 진행 상황은 **스트리밍 콜러블**(`.stream()`)로 받습니다.

### `tomatoChat`
```ts
// request
{ roomId: string; messageId: string }      // 사용자가 방금 보낸 메시지 id (클라이언트가 먼저 저장)
// stream chunks
{ type: 'delta'; text: string }            // 답변 토큰
{ type: 'status'; stage: 'thinking' | 'searching' | 'drawing' }
// result
{ messageIds: string[] }                   // 서버가 저장한 봇 메시지 id들
```
- AI 방(`ai_{uid}`)에서는 모든 메시지에, 일반 방에서는 `@토마토`로 시작하는 메시지에 응답.
- 모델: `OPENAI_CHAT_MODEL`(기본 `gpt-6.1-terra`), Responses API, 도구: `web_search`(정보 공유), `create_image`(대화 중 그림 요청 시 이미지 파이프라인 호출).
- 최근 30개 메시지를 맥락으로 사용. 최종 답변은 `senderId: 'tomato'` 메시지로 Firestore에 저장(스트림은 즉시 표시용).
- 저장 직전 `withLinkPreviews`(`functions/src/linkPreview.ts`)가 본문의 주소(일반·마크다운 링크, `utm_*` 제거)를 뽑아 본문에서 지우고 `links`에 og 정보를 담습니다. AI 방과 `@토마토` 호출 모두 같은 경로.
  - SSRF 방지: http/https만, 포트 80/443만, DNS 조회 결과가 사설·루프백·링크로컬·메타데이터 대역이면 요청하지 않음, 리다이렉트는 직접 따라가며 매번 다시 검사, 요청당 4초·전체 6초·600KB 상한.
  - 가져오지 못한 사이트(예: 봇 차단)는 도메인 이름만 있는 카드로 남깁니다.

### `aiImage`
```ts
// request
{
  roomId: string;
  mode: 'generate' | 'edit';
  prompt: string;                 // 사용자 입력(한국어 가능)
  style: string;                  // 'auto' | 'photo' | 'illustration' | '3d' | 'anime' | 'watercolor' | 'cinematic' | 'sticker' | 'minimal'
  aspect: 'square' | 'landscape' | 'portrait';
  sourcePath?: string;            // edit: Storage 경로 (users/{uid}/ai-src/* 또는 rooms/{roomId}/**)
  maskPath?: string;              // edit(선택): 투명 영역 = 수정 영역
  enhance?: boolean;              // 프롬프트 자동 설계 (기본 true)
  post?: boolean;                 // true면 서버가 완성본을 그 방에 type 'ai_image' 메시지로 바로 보냄
}
// stream chunks
{ type: 'stage'; stage: 'planning' | 'generating' | 'reviewing' | 'refining' | 'saving'; attempt: number }
// result
{
  url: string; path: string; w: number; h: number;
  finalPrompt: string; style: string; size: string; model: string;
  score: number | null;           // 품질 게이트 종합 점수
  review: { scores: Record<string, number>; issues: string[] } | null;
  attempts: number;
  messageId?: string;             // post: true 일 때 서버가 보낸 메시지 id
}
```
- 웹은 `post: true`로 부르고 결과를 따로 검사받지 않습니다. 작업은 `AiJobsProvider`(`web/src/state/aiJobs.tsx`)가 화면 전체에서 하나만 들고 있어서, 시트를 닫고 다른 방·탭으로 가도 계속되고 끝나면 토스트로 알립니다.
- 한 사람당 동시에 1건: 서버가 시작할 때 `aiUsage/lock_{uid}`(`{ uid, token, startedAt }`)를 트랜잭션으로 잡고, 이미 10분 안의 잠금이 있으면 `already-exists`("아직 만들고 있는 이미지가 있어요…")로 거절합니다. 끝나면(실패 포함) 자기 토큰일 때만 지웁니다. 함수가 죽어 남은 잠금은 10분 뒤 무시됩니다.
- `post`를 보내지 않는 예전 화면은 결과만 받습니다(하위 호환).

## 5. 이미지 품질 하네스 개요
`docs/ai-image-harness.md` 참고. 요약:
1. **Plan** — `gpt-6.1-terra`가 사용자 문장을 구조화된 아트 디렉션 스펙(JSON Schema strict)으로 변환
2. **Render** — 스펙 + 스타일 프리셋 + 품질 부스터 블록을 결정적 템플릿으로 최종 프롬프트화
3. **Generate** — `gpt-image-2.6-sunburst` (`images.generate` / `images.edit`, `input_fidelity: high`)
4. **Review** — `gpt-6.1-terra` 비전 심사(루브릭: 의도 충실도·미감·기술 품질·구도·텍스트 정확도·(수정 시) 보존도)
5. **Refine** — 기준 미달 시 심사 피드백을 반영해 재설계 후 재생성, 최고점 결과 반환
6. **Benchmark** — `functions/harness/`에서 독립 재채점(절대 루브릭)과 시리즈 일관성 심사 → 품질·일관성 점수 리포트(목표 90+)

## 바탕화면 토마토 (desktop/, Electron)

- **창 2개 + 트레이**: 캐릭터 창(투명·테두리 없음·항상 위·포커스 안 뺏음, 작업 영역 맨 아래에 붙음, 460×300 — 화면 가장자리에서도 말풍선이 잘리지 않도록 캐릭터보다 넓고 일부는 화면 밖으로 나갈 수 있음)과 채팅 창(배포된 웹앱 `loadURL`, 닫으면 숨김, `backgroundThrottling: false`).
- **알림 경로**: 웹앱 `DesktopNotifier`(Shell 안, 데스크톱에서만) 가 방 목록 구독의 `lastMessage` 변화를 보고 → `tomatokDesktop.notify()` → 메인(`chat:notify`, 보낸 창·Origin 확인 후 값 정리 `notice.js`) → 캐릭터 창(`mascot:notify`). 추가 Firestore 읽기 없음.
- **열기 경로**: 말풍선 클릭 → `mascot:open` → 메인이 채팅 창 표시 → `desktop:open-message` → 웹앱 `openRoom(roomId, messageId)` → `?room=…&msg=…` → `ChatRoom` 이 메시지가 목록에 나타나면 이동·반짝임(최대 2.5초 대기 후 예전 메시지면 더 불러오기). 창이 막 다시 만들어진 경우 preload 가 요청을 들고 있다가 웹앱 준비 후 전달.
- **`lastMessage.id`**: 클라이언트 `sendMessage`, 서버 `postBotMessage`·`postUserMessage` 가 메시지 문서 id 를 함께 저장(규칙은 `lastMessage` 안쪽 모양을 검사하지 않아 규칙 변경 없음). 예전 방은 id 가 없어 방만 열림.
- **로그인 중계**: `loopback.js` — `127.0.0.1:임시포트` 에서 `POST /callback` 하나만 받음(Origin = 웹앱, state 일치, 64KB 제한, 5분 제한, 받으면 즉시 닫음). 웹앱 `/desktop-login` 은 포트(1024~65535)·state 모양을 검사하고 Google 팝업 로그인 후 ID 토큰만 폼 POST(목적지는 항상 127.0.0.1).
- **알림음** (0.2.0): 캐릭터 창 `renderer/chime.js` 가 Web Audio로 만든 짧은 소리(띠롱·뽀롱·딩동, 1.2초 간격 제한). 설정 `sound` 는 메인이 저장하고 `mascot:sound` 로 알려 줌. 캐릭터 창은 `autoplayPolicy: 'no-user-gesture-required'`.
- **숨기기 = 작은 아이콘** (0.3.1): 설정 `showMascot` 이 false 면 캐릭터 창은 그대로 두고 렌더러가 `#stage.is-mini` 로 큰 토마토·♪·말풍선을 감추고 `#mini`(46px 동그라미, `assets/icon.png`)만 보임. 처음 상태는 `loadFile` 의 `?mini=1` 로 넘겨 깜빡임 없음, 바꿀 때는 `mascot:mini`. 아이콘 탭(끌지 않은 경우) → `mascot:show` → `setMascotVisible(true)`. 드래그·오른쪽 클릭은 캐릭터와 같은 코드(`draggable`). 알림은 메인이 항상 넘기고, 렌더러가 아이콘일 때 말풍선 없이 폴짝 + 알림음. 캐릭터·아이콘은 CSS `--lift: 6px` 만큼 창 바닥에서 띄움(배율 150%에서 작업 영역 경계가 반 픽셀).
- **말풍선** (0.3.0): `renderer/mascot.html` 의 `#note`(말풍선+꼬리를 감싼 판)에 `filter: drop-shadow` 를 걸어 둘을 한 모양으로 그림자·윤곽 처리. 글꼴은 `renderer/fonts/PretendardVariable.woff2`(CSP `font-src 'self'`). 보낸 사람 사진이 없으면 웹앱 `DesktopNotifier` 가 `defaultAvatarFor(uid)` 주소를 보냄(같은 출처라 `cleanPhoto` 통과).
- **작업 표시줄·트레이 알림** (0.3.3, `src/attention.js`): `chat:notify` 가 통과하면 `attention()` — 채팅 창이 포커스가 없으면 `flashFrame(true)`(창 `focus` 때 `flashFrame(false)`), 트레이 그림을 `tray.png`/`tray-unread.png` 로 6번 번갈아 바꾼 뒤 실제 상태. `chat:unread` 마다 `setOverlayIcon(assets/badge/<1~9|9plus>.png)` 와 트레이 점 갱신, 창 `show`·`ready-to-show` 때 배지 다시 붙임. 그림은 `scripts/make-badges.py`(Pillow, Segoe UI Bold)로 16px + @2x.
- **읽음 처리 기준** (2026-12-15): 웹 `ChatRoom` 은 `visibilityState === 'visible' && document.hasFocus()` 일 때만 `markRead` — 보이기만 하고 다른 앱을 쓰는 중이면 안 읽음으로 남아 데스크톱 숫자·배지가 쌓임. `focus`/`blur`/`visibilitychange` 로 다시 계산. (그룹방의 라운지 화면은 채팅 창을 닫아 둬도 방이 열려 있는 것이라 포커스가 있으면 읽음 처리됨 — 라운지에 말풍선으로 보이기 때문)
- **음악 단추** (0.3.2): `#music-btn` 안의 그림 두 장(`.mb-play`·`.mb-pause`)을 `#stage.music-on` 으로 바꿔 보임(글자 ♪/■ 대신). 캐릭터 오른쪽 아래 `left: 50% + 58px`·`bottom: var(--lift)`·26px — 캐릭터 그림 3종의 알파 윤곽과 겹치지 않는 가장 가까운 자리를 계산해 정함. `.char` 상자(120px)와 2px 겹쳐 있어 캐릭터에서 단추로 마우스를 옮겨도 `near` 가 끊기지 않음. 오른쪽 끝 위치 제한은 `geometry.js` 의 `RIGHT_EXTRA`(30px)만큼 더 안쪽.
- **토마토 뮤직** (0.2.0~): 세 번째 창(투명·항상 위, 캐릭터 가운데에서 150px 떨어진 옆자리 — 말풍선 ±140px 를 피함, 작업 표시줄 위, 캐릭터를 끌면 따라감)이 웹앱 주소의 `/desktop-player.html`(Vite 두 번째 입력, `web/src/player/main.ts`)을 띄움. 유튜브 IFrame API(youtube-nocookie) — `file://` 페이지는 유튜브가 막아서(Referer 없음) 웹 주소로 둠. preload `preload-music.js` 가 같은 Origin 에서만 `window.tomatokMusic`(state·resize·hide·onCommand) 노출. 메인: `mascot:music`(♪/■) → 켜기(패널 표시 + `play`) / 끄기 `stopMusic`(`pause` + 음소거 + 숨김), 패널의 ×·Esc·창 닫기 `music:hide` → `closeMusicPanel`(창만 숨김, 음악 계속 — 0.3.0, 사용자 선택), 메뉴 '음악 창 열기'(재생 중이고 창이 숨겨졌을 때), `chat:music-play`(채팅의 🍅 토마토로 듣기, https 유튜브 주소만 `music.js` 로 거름) → `add`. 패널이 보내는 재생 상태로 캐릭터 그림(헤드폰)·메뉴 글자를 바꿈. 곡 목록은 패널 페이지 localStorage.
- **보안**: preload 는 `process.argv` 로 받은 웹앱 Origin 과 현재 페이지 Origin 이 같을 때만 브리지 노출. 메인 IPC 는 보낸 webContents 와 프레임 Origin 확인. 채팅 창의 다른 주소 이동·새 창은 기본 브라우저(http/https 만). 권한 요청은 웹앱 Origin 의 `clipboard-sanitized-write`·`fullscreen` 만 허용. `--app-url` 은 localhost 만 허용.


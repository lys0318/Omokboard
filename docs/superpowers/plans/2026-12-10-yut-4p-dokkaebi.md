# 윷놀이 4인 대전 + 도깨비 윷 구현 계획

> **에이전트 작업자용:** 필수 하위 스킬은 superpowers:subagent-driven-development(권장) 또는 superpowers:executing-plans. 작업 단위로 실행하고, 단계는 체크박스(`- [ ]`)로 추적한다.

**목표:** `/yut`에 온라인·같은 기기 2~4인 대전을 넣는다. 그 위에 멍석 튕기기와 도깨비 주머니가 있는 새 규칙 '도깨비 윷'을 얹는다.

**구조:** 서버 방(`worker/room.js`)은 게임이 `yut`일 때만 새 파일 `worker/yut-room.js`로 넘긴다. 다른 게임의 2인 경로는 손대지 않는다. 좌석 계산과 판 시작 상태는 순수 함수 모듈 `worker/yut.mjs`에 둔다. 튕기기 시뮬레이션·도깨비 칸 배치·카드 뽑기는 서버와 브라우저가 함께 쓰는 ESM 하나(`yut-dokkaebi.mjs`)에 둔다. 브라우저 엔진 `yut.js`는 p1·p2 고정을 걷어내고 참가자 목록 `order`로 돈다.

**기술:** Cloudflare Workers + Durable Object, 고전 스크립트 브라우저 코드, vitest(`@cloudflare/vitest-pool-workers`), Node vm 측정 스크립트.

**설계 문서:** `docs/superpowers/specs/2026-12-09-yut-4p-dokkaebi-design.md`

## 전체 제약

- 기본 윷 규칙은 그대로 둔다. 도깨비 윷을 고르지 않은 사람에게는 인원수만 빼고 지금과 똑같아야 한다.
- 서버 방을 바꾸는 범위는 윷놀이만이다. 기존 테스트는 모두 그대로 통과해야 한다. 유일한 예외로 `test/throw.spec.js`의 `setup()`에 '시작' 절차를 넣는다(작업 2). 윷놀이 방이 이제 자동으로 시작하지 않기 때문이다.
- 말 색과 차례 순서는 빨강·파랑·초록·노랑이다. 좌석 이름은 `black`·`white`·`green`·`yellow`이고 엔진 키 `p1`~`p4`에 순서대로 대응한다.
- 인원은 온라인 2~4명, 같은 기기 2~4명이고, AI 대전은 1대1만 된다.
- 튕기기 시뮬레이션에는 덧셈·곱셈·비교만 쓴다. 삼각함수와 `Math.sqrt`·`Math.hypot`은 쓰지 않고, 크기는 제곱끼리 비교한다.
- 다른 게임의 이름이나 카드 이름("증강", "황금열쇠" 등)을 쓰지 않는다.
- 사용자에게 보이는 글은 한국어이고, 영어판(`/en/yut`)에도 같은 기능과 같은 뜻의 영어 문구가 나온다.
- 커밋·푸시는 사용자가 요청할 때만 한다. main에 푸시하면 바로 배포된다. 그래서 각 작업은 검사 통과로 끝나고, 커밋 단계를 두지 않는다.
- 손대는 파일은 모두 LF다. 줄바꿈 방식을 바꾸지 않는다.
- `yut.html`이 불러오는 스크립트는 바꾼 것만 `?v=`를 올린다(`yut.js` 8, `adapters/yut.js` 2, `multiplayer.js` 6, `lang.js` 14). 다른 페이지의 스크립트 태그는 건드리지 않는다. `_headers`가 매 요청 재검증하므로 그걸로 충분하다.

## 리뷰 초점

어느 작업의 테스트도 직접 겨냥하지 않지만, 사람이 실제로 부딪히기 쉬운 경우 다섯 가지다. 각 줄의 테스트는 담당 작업에 넣었다.

1. **로비에서 방장이 나가거나 끊김:** 다음 자리 사람이 방장이 되고 그 사람 화면에 '시작' 버튼이 켜져야 한다. 테스트는 작업 2.
2. **차례인 사람이 끊긴 채 유예 만료:** 차례가 다음 사람에게 넘어가고, 저장된 판에 그 사람이 던져 둔 결과가 남지 않아야 한다. 테스트는 작업 3.
3. **보호막 말과 다른 사람 말이 함께 선 칸에 누가 도착함:** 보호막 없는 말은 모두 잡히고 보호막 말은 남아야 한다. 테스트는 작업 11.
4. **주머니 카드를 기다리는 중 새로고침:** 다시 들어오면 주머니가 다시 열려야 하고, 판이 멈추면 안 된다. 테스트는 작업 12.
5. **폰에서 멍석을 드래그 없이 톡 침:** 아무 일도 일어나지 않고 던지기도 소비되지 않아야 한다. 테스트는 작업 8(서버 검사)과 작업 12(멍석 드래그).

---

# 1부: 4인 대전

1부만 끝내도 배포할 수 있다(작업 7).

### Task 1: 좌석 계산 모듈 `worker/yut.mjs`

**파일:**
- 만들기: `worker/yut.mjs`
- 테스트: `test/yut-seats.spec.js`

**인터페이스:**
- 만드는 것 (모두 순수 함수, 입력을 바꾸지 않음):
  - `GAME_ID = 'yut'`, `SEATS = ['black','white','green','yellow']`, `MIN_PLAYERS = 2`
  - `emptyPlayers(hostToken) → { black:{token,connected:false}, white:null, green:null, yellow:null }`
  - `activeSeats(players) → string[]`: `SEATS` 순서대로, 값이 있는 자리만
  - `hostOf(players) → string|null`: 활성 자리 중 `connected !== false`인 첫 자리. 연결된 사람이 없으면 `activeSeats(players)[0] ?? null`. 로비에서 방장이 끊기면 다음 사람이 방장이 된다
  - `nextActive(players, seat) → string|null`: `SEATS`를 돌며 `seat` 다음의 첫 활성 자리를 준다. `seat` 자신이 비활성이어도 된다. 활성 자리가 `seat` 하나뿐이면 `seat`를 주고, 하나도 없으면 `null`
  - `lobbyState(rule) → { rule }`: `rule === 'dokkaebi'`이면 `'dokkaebi'`, 아니면 `'basic'`
  - `gameState(rule, seats, rand) → { rule, seats }`: `rand`는 [0,1)을 주는 함수. 2부(작업 10)에서 `nodes`가 붙는다
  - `dropSeat(state, seat, turnChanged) → state`: `state.seats`에서 그 자리를 뺀다. `turnChanged`이면 `results: []`, `canThrow: true`, `phase: 'throw'`로 돌린다. `state`가 null이면 null
  - `sanitizeMove(players, move) → { nextTurn, state } | { error: 'BAD_TURN' }`: `nextTurn`이 `SEATS`에 없으면 오류다. 비활성 자리면 `nextActive(players, nextTurn)`로 바꾼다. `state`가 객체면 `seats: activeSeats(players)`로 덮어쓴다

- [ ] **1단계: 실패하는 테스트 쓰기** — `test/yut-seats.spec.js`에 `../worker/yut.mjs`를 불러와 아래를 확인한다.
  - `activeSeats({black:{},white:null,green:{},yellow:null})` → `['black','green']`
  - `nextActive(위 players, 'black')` → `'green'`, `'green'` → `'black'`, 비활성 `'white'` → `'green'`
  - `hostOf({black:null,white:{},green:{},yellow:null})` → `'white'`. `hostOf({black:{connected:false},white:{connected:true},green:null,yellow:null})` → `'white'`
  - `dropSeat({seats:['black','white','green'],results:[{v:3}],canThrow:false,phase:'selectToken'}, 'white', true)` → `seats` `['black','green']`, `results` `[]`, `canThrow` true, `phase` `'throw'`. `turnChanged` false면 `results`가 그대로다
  - `sanitizeMove(players, {nextTurn:'purple'})` → `{error:'BAD_TURN'}`. 비활성 `'yellow'` → 다음 활성 자리. `state.seats`는 활성 목록으로 덮어쓴다
- [ ] **2단계: 실행해서 실패 확인** — `npx vitest run test/yut-seats.spec.js` → 모듈이 없어서 실패
- [ ] **3단계: `worker/yut.mjs` 구현** — 위 인터페이스대로 짠다. 머리 주석에 "윷놀이 4인 방의 좌석 계산(순수 함수). 저장·전송은 yut-room.js"라고 적는다(`ttakji.mjs` 머리 주석과 같은 형식).
- [ ] **4단계: 통과 확인** — 같은 명령 → PASS

### Task 2: 윷놀이 방 입장·로비·시작

**파일:**
- 만들기: `worker/yut-room.js`
- 고치기: `worker/room.js` (`onJoin` 앞부분, `webSocketMessage`, `create`)
- 테스트: `test/yut-room.spec.js` (만들기), `test/throw.spec.js` (`setup()`만)

**인터페이스:**
- 가져다 쓰는 것: 작업 1 전부
- 만드는 것 (`worker/yut-room.js`, 첫 인자 `room`은 `RoomDO` 인스턴스로 `ctx`·`send`·`broadcast`·`rescheduleAlarm`을 쓴다):
  - `join(room, ws, token)`, `start(room, ws)`, `close(room, ws)`(이 작업에서는 로비 끊김만. 시작한 판의 끊김은 작업 3)
  - 소켓 첨부: `ws.serializeAttachment({ color, yut: true })`. 이후 `room.js`는 첨부의 `yut`으로 보낼 곳을 고른다
- 서버 → 브라우저 메시지:
  - `joined`에 `seats: activeSeats`와 `host`를 더한다. 나머지 필드는 지금과 같다
  - `{ type:'lobby', seats, host }`: 로비에서 사람이 들고 날 때, 방금 들어온 사람을 **뺀** 나머지에게 보낸다. 들어온 사람은 `joined`로 받는다
  - `{ type:'start', turn, seats, state }`: 모두에게 보낸다
  - 거절은 기존 형식 `{ type:'rejected', reason, state, seq, turn }`을 쓴다(`seq`를 빼면 브라우저 `session.seq`가 망가진다)

**정할 것:**
- `create`: `gameId === 'yut'`이면 `players: emptyPlayers(token)`, `state: lobbyState(initialState?.rule)`로 만들고 저장 키 `rule`도 둔다
- `join`은 `blockConcurrencyWhile` 안에서 처리한다.
  1. 토큰이 맞으면 원래 자리로 돌아간다.
  2. 아니고 상태가 `waiting`이면 첫 빈자리에 앉고, 빈자리가 없으면 `ROOM_FULL`.
  3. 아니면(시작한 뒤) `ALREADY_STARTED`.
  - 들어와도 로비는 `waiting` 그대로다(자동 시작 없음). 시작한 판에 돌아온 경우, 활성 자리가 모두 연결돼 있으면 `playing`이고 하나라도 끊겨 있으면 `paused`다.
  - 같은 자리의 옛 소켓을 닫는 처리와 재접속 알림은 지금 `onJoin` 그대로 옮긴다.
- `start`: 보낸 사람이 `hostOf`가 아니면 `NOT_HOST`, 상태가 `waiting`이 아니면 `NOT_WAITING`, 연결된 활성 자리가 2 미만이면 `NEED_PLAYERS`로 거절한다.
  - 통과하면 끊긴 로비 자리를 비운다. `first = hostOf`, `turn = first`, `seq: 0`, `state = gameState(rule, activeSeats, rnd)`, `status: 'playing'`.
  - 그다음 `start` 메시지를 보낸다.
- 로비에서 끊김(`close`)은 `connected: false`로 표시하고 나머지에게 `lobby`를 보낸다(`host`는 `hostOf`가 다시 계산). 상태는 `waiting`으로 둔다. 자리를 비우는 일은 작업 3의 유예 만료가 한다.
- `room.js`는 이렇게만 바꾼다.
  - `onJoin`: `initialized` 검사 직후 `gameId`가 `yut`이면 `YutRoom.join`으로 넘긴다.
  - `webSocketMessage`: `'start'`를 `YutRoom.start`로 보낸다.
  - `webSocketClose`: 첨부에 `yut`이 있으면 `YutRoom.close`로 넘긴다.
  - 나머지 게임의 코드는 한 줄도 바꾸지 않는다.

- [ ] **1단계: 실패하는 테스트 쓰기** — `test/yut-room.spec.js`. 접속 헬퍼는 `test/throw.spec.js`의 큐 방식 `connect`를 복사해 쓴다.
  - `4명 입장은 black·white·green·yellow, 5번째는 ROOM_FULL`
  - `2명이 모여도 자동 시작하지 않는다`: 방장이 `{type:'lobby', seats:['black','white'], host:'black'}`을 받는다. 두 번째 사람의 `joined.status`는 `'waiting'`이다
  - `방장이 아니면 NOT_HOST, 혼자면 NEED_PLAYERS`
  - `방장이 시작하면 모두 start를 받는다`: 3명이 모였을 때 `turn:'black'`, `seats` 3개, `state` `{rule:'basic', seats}`가 온다
  - `시작한 방에 새 사람은 ALREADY_STARTED, 토큰이 있는 사람은 자리 복귀`
  - (리뷰 초점 1) `로비에서 방장이 나가면 다음 자리가 방장`: 방장 소켓을 닫은 뒤 `lobby.host === 'white'`가 오고, white의 `start`는 통과한다(이 시점엔 연결된 사람이 2명 이상이어야 하므로 3명으로 시작)
- [ ] **2단계: 실행해서 실패 확인** — `npx vitest run test/yut-room.spec.js` → FAIL
- [ ] **3단계: `worker/yut-room.js`의 `join`·`start`를 구현하고 `room.js`에서 넘겨 주기**
- [ ] **4단계: `test/throw.spec.js`의 `setup()` 고치기** — 두 번째 입장 뒤 `await a.next()`(lobby)를 받는다. 이어서 `a.ws.send({type:'start'})`를 보내고 `a.next()`·`b.next()`(start)를 받는다. 테스트 본문은 바꾸지 않는다.
- [ ] **5단계: 전체 통과 확인** — `npm test` → 모든 파일 PASS(기존 84개 + 새 테스트)

### Task 3: 차례 검사, 나감·유예 만료, 재대결

**파일:**
- 고치기: `worker/yut-room.js` (`leave`, `expireSeats`, `rematch` 추가, `close`를 시작한 판까지 넓힘), `worker/room.js` (`onMove`의 yut 분기 한 곳, `onLeave`·`onRematch`·`alarm` 앞에서 yut면 넘기기)
- 테스트: `test/yut-room.spec.js`에 추가

**인터페이스:**
- 가져다 쓰는 것: 작업 1의 `nextActive`·`dropSeat`·`sanitizeMove`·`gameState`
- 만드는 것: `leave(room, ws)`, `expireSeats(room, now)`, `rematch(room, ws)`, 그리고 작업 2의 `close`를 넓힌다
- 새 메시지:
  - `{ type:'removed', seat, turn, seq }`: 남은 모두에게. `seq`는 올리지 않는다(차례가 빠진 사람에게서 넘어가면 그 사람은 끊겨 있으니 보낼 수가 없다)
  - `{ type:'opponent', event, seat }`: 지금 메시지에 `seat`만 더한다

**정할 것:**
- `onMove`: `gameId`가 `yut`이면 기존 seq·차례 검사를 통과한 뒤 `sanitizeMove`를 거친다. 오류면 `BAD_TURN`으로 거절하고, 아니면 바뀐 `nextTurn`·`state`를 저장하고 보낸다.
- 자리 빼기(`removeSeat`, 모듈 안에서만 쓰는 함수)는 이 순서로 한다.
  1. `players[seat] = null`.
  2. `turn === seat`이면 `turn = nextActive`, 그리고 `state = dropSeat(state, seat, true)`. 아니면 `dropSeat(state, seat, false)`.
  3. 남은 활성 자리에 따라 끝을 정한다.
     - 2 이상이면 `removed`를 보낸다.
     - 상태가 `finished`이고 남은 사람이 모두 재대결 준비를 마쳤으면 바로 재대결을 시작한다.
- 남은 활성 자리가 2 미만일 때:
  - **나가기**(`leave`)는 로비로 돌아간다: `status:'waiting'`, `seq:0`, `state: lobbyState(rule)`, `rematchReady:{}`. 기존과 같은 `status`/`OPPONENT_LEFT_ROOM`과 `lobby`를 보낸다.
  - **유예 만료**는 `status:'finished'`로 끝내고 `OPPONENT_LEFT`를 보낸다.
- 로비에서 나가기는 자리만 비우고 `lobby`를 보낸다.
- 끊김(`close`): `players[seat].graceDeadline = now + GRACE_MS`. 방 `graceDeadline`은 자리별 마감 중 가장 이른 값이다(알람 하나를 같이 쓰기 위해서다). 시작한 판이면 `status:'paused'`다.
- 돌아옴(작업 2의 `join`): 그 자리의 마감을 지우고 방 `graceDeadline`을 다시 계산한다.
- `alarm`: `yut`이면 기존의 "paused + 유예 → finished" 분기 대신 `expireSeats`를 부른다. 마감이 지난 자리는 로비면 비우고, 시작한 판이면 `removeSeat`. 방 만료 처리는 공통 코드 그대로다.
- `rematch`: 남은 활성 자리가 모두 준비되면 시작한다.
  - `first = nextActive(players, 지난 first)`, `turn = first`, `state = gameState(rule, activeSeats, rnd)`.
  - 메시지는 기존 `rematch_start` 형식(`turn`·`state`)을 쓴다. 다 안 모였으면 기존처럼 `rematch_wait`.

- [ ] **1단계: 실패하는 테스트 쓰기** — `test/yut-room.spec.js`에 더한다.
  - `없는 자리를 다음 차례로 보내면 BAD_TURN, 빈자리면 다음 사람`: 3명(black·white·green)일 때 black의 `nextTurn:'yellow'` → 돌아오는 `move.turn`은 `'black'`
  - `move의 state.seats는 서버가 활성 자리로 덮어쓴다`
  - `판 중 나가기: 3명이면 removed, 차례가 넘어간다`: white 차례에 white가 `leave` → `{type:'removed', seat:'white', turn:'green'}`
  - `판 중 나가기: 2명이면 남은 사람은 로비로`: `status:'waiting'`과 `reason:'OPPONENT_LEFT_ROOM'`, 그다음 `lobby`
  - (리뷰 초점 2) `차례인 사람의 유예가 만료되면 다음 사람 차례, 저장된 결과는 비워진다`: `runInDurableObject`로 yut 방 저장소를 넣는다. `players.white.graceDeadline`은 지난 시각, `turn:'white'`, `state.results:[{v:3,name:'걸'}]`. `alarm()` 뒤 `turn`은 `'green'`, `state.results`는 `[]`, `players.white`는 null
  - `유예 만료로 1명만 남으면 finished`
  - `재대결은 남은 모두가 눌러야 시작, 선공은 다음 사람`: 3명이 끝난 판에서 2명 → `rematch_wait`, 3명째 → `rematch_start.turn`은 지난 선공의 다음 자리
  - `한 명이 나간 뒤 남은 둘이 준비하면 재대결 시작`
- [ ] **2단계: 실패 확인** — `npx vitest run test/yut-room.spec.js` → 새 테스트 FAIL
- [ ] **3단계: 구현**
- [ ] **4단계: 전체 통과 확인** — `npm test` → 모두 PASS

### Task 4: 엔진 `yut.js`를 2~4명으로

**파일:**
- 고치기: `yut.js`, `scripts/yut-ai-check.mjs` (`g.order = ['p1','p2']` 한 줄)
- 만들기: `scripts/yut-engine-check.mjs`

**인터페이스:**
- 만드는 것 (`yut.js` 맨 위 상수와 `YutGame` 메서드):
  - `YUT_KEYS = ['p1','p2','p3','p4']`, `YUT_SEAT = {p1:'black',p2:'white',p3:'green',p4:'yellow'}`, `YUT_KEY_OF`(반대 방향)
  - `this.order: string[]`: 이번 판에 참가 중인 키, 차례 순서
  - `startGame(mode, diff, count = 2)`: AI는 항상 2명
  - `nextPlayer(key) → string`: `YUT_KEYS`를 돌며 `key` 다음에 오는 `order` 안의 키. `key`가 이미 빠졌어도 동작한다
  - `executeMove(player, idx, value)`: 도착 칸에 있는, `order` 안의 다른 모든 사람 말을 잡는다. 반환값은 `{ dest, captured, finished }` 그대로
  - `removePlayer(key, newCurrentKey)`: `order`에서 뺀다. 차례가 바뀌면 `results:[]`, `canThrow:true`, `phase:'throw'`로 돌리고 선택을 지운다. `throwResultEl`에 "초록이 나가서 말을 뺐습니다" / "Green left — their mal are removed"를 띄운다
  - `setupOnline({ seats, turn, rule, nodes })`: `order = seats`를 키로 바꾼 것. 말은 모두 대기, `current = YUT_KEY_OF[turn]`. `rule`·`nodes`는 2부에서 쓴다
  - `playerName(key)`: AI 모드면 p1 '나'/'You', p2 'AI'. 아니면 빨강·파랑·초록·노랑 / Red·Blue·Green·Yellow
  - `get currentTurn()` → `YUT_SEAT[this.current]`
- 엔진 안에서 `'p1'`·`'p2'`를 직접 가리키는 곳은 모두 `order`·`playerName`·색 표로 바꾼다. 남겨도 되는 곳은 AI 대전 코드(AI = p2, 상대 = p1)뿐이다. AI 대전은 늘 1대1이기 때문이다.

**정할 것:**
- 색 (말 / 말 하이라이트 / 상태 글자색):
  - p1: `#ef4444` / `#ff9a9a` / `#fca5a5` (지금 값)
  - p2: `#3b82f6` / `#9ec2ff` / `#93c5fd` (지금 값)
  - p3: `#22c55e` / `#86efac` / `#86efac`
  - p4: `#eab308` / `#fde047` / `#fde047`
- 대기 말 자리 `waitPos(key, k)`. 이 값이면 칸·완주 표시와 겹치지 않는다(계산해 봄).
  - p1: 오른쪽(`x = W − 0.04W`), 위에서 아래로 `y = 0.05W + k·0.11W`
  - p2: 왼쪽(`x = 0.04W`), 위에서 아래로 같은 식
  - p3: 왼쪽, 아래에서 위로 `y = 0.95W − k·0.11W`
  - p4: 오른쪽, 아래에서 위로 같은 식
- 상태 표시줄의 플레이어 칸은 `yut-player-p{n}` / `yut-p{n}-info`다(작업 6에서 만든다). `order`에 없는 칸은 `hidden` 클래스로 숨긴다. 요소가 없으면 건너뛴다(vm 검사와 1부 중간 단계용).

- [ ] **1단계: 실패하는 검사 스크립트 쓰기** — `scripts/yut-engine-check.mjs`. `scripts/solo-stats.mjs`의 `load` 방식으로 `YutGame` 프로토타입만 꺼낸다(DOM 없음). 실패하면 `process.exit(1)`.
  - `차례 순서`: `order=['p1','p2','p4']`일 때 `nextPlayer('p2')` → `'p4'`, `nextPlayer('p4')` → `'p1'`, 빠진 `'p3'` → `'p4'`
  - `모든 상대 잡기`: p2·p3 말이 7번 칸에 있을 때 p1이 7번에 도착하면 둘 다 대기로 돌아가고 `captured`는 true. `order`에 없는 p4 말은 건드리지 않는다
  - `승리`: p3의 `done`이 4가 되면 `checkWin()`이 true(`setTimeout` 안의 DOM 부분은 vm 문맥에 가짜 `setTimeout`을 넣어 무시한다)
  - `빠진 사람 건너뛰기`: p2 차례에 `removePlayer('p2','p3')` → `current`는 `'p3'`, `results`는 `[]`, `order`에 p2 없음(DOM 접근은 가짜 `throwResultEl` 등으로 막는다)
- [ ] **2단계: 실패 확인** — `node scripts/yut-engine-check.mjs` → 실패
- [ ] **3단계: `yut.js` 고치기**
- [ ] **4단계: 통과 확인** — `node scripts/yut-engine-check.mjs`, `node scripts/yut-ai-check.mjs 2000` → 둘 다 OK. AI 난이도 순서가 그대로여야 한다

### Task 5: 온라인 공통 `multiplayer.js`와 윷놀이 어댑터

**파일:**
- 고치기: `multiplayer.js`, `adapters/yut.js`

**인터페이스:**
- 가져다 쓰는 것: 작업 2·3의 메시지, 작업 4의 `setupOnline`·`removePlayer`·`YUT_SEAT`·`YUT_KEY_OF`
- `multiplayer.js`의 `handle()`은 모두 더하기만 한다. 다른 게임은 이 메시지를 받지 않으므로 영향이 없다.
  - `joined`: `msg.seats`가 있으면 `ui.onLobby?.(msg.seats, msg.host)`를 부른다. `restore`에는 넘기지 않는다(시작한 판의 상태에는 서버가 `seats`를 이미 넣어 둔다)
  - `lobby`: `ui.onLobby?.(msg.seats, msg.host)`
  - `start`: `session.seq = 0`, `game.resetGame()`, `adapter.restore(game, { ...msg.state, turn: msg.turn })`, `ui.onStatus('playing')`, `updateInput`
  - `removed`: `adapter.onRemoved?.(game, msg.seat, msg.turn)`, `updateInput`
  - `default`: `adapter.onMessage(game, msg, session.color)`. 숫자야구 어댑터는 셋째 인자를 무시한다
- `adapters/yut.js`:
  - `serialize`: `players`(p1~p4의 `tokens`·`done`), `results`, `canThrow`, `phase`, `turn`(=`YUT_SEAT[current]`), `seats`(=`order`를 자리로 바꾼 것)
  - `restore(game, state)`: `state.players`가 없으면(로비·시작 상태) `game.setupOnline(state)`. 있으면 지금처럼 통째로 반영하되, `order`는 `state.seats`로 정한다
  - `onRemoved(game, seat, turn)` → `game.removePlayer(YUT_KEY_OF[seat], YUT_KEY_OF[turn])`

- [ ] **1단계: 고치기**
- [ ] **2단계: 다른 게임이 그대로인지 확인** — `npm test` PASS. `npm run build` 후 `npm run dev`로 띄우고, 오목 온라인 방을 탭 두 개로 만들어 한 수씩 둔다. 콘솔 오류가 없어야 한다. 4인 화면 확인은 작업 6에서 한다

### Task 6: 화면 `yut.html` + 문구 `lang.js`

**파일:**
- 고치기: `yut.html` (모드 단계, `.game-info`, `#room-panel`, 온라인 인라인 스크립트, 스크립트 `?v=`), `lang.js` (한/영 키)

**정할 것:**
- 같은 기기 인원: '1:1 하기' 버튼을 누르면 새 단계 `yut-step-count`가 뜬다.
  - 버튼은 `yut-count-2`/`-3`/`-4`(2명/3명/4명, 2 Players…)이고 `startGame('pvp', null, n)`을 부른다.
  - 뒤로 버튼은 `yut-step-mode`로 간다.
  - '1:1 하기' 라벨은 '같은 기기에서' / 'Same Device'로, 설명은 '2~4명이 번갈아' / '2–4 players, one device'로 바꾼다(`data-i18n` 대신 ko-only/en-only span).
- 플레이어 칸: `yut-player-p3`·`yut-player-p4`와 `me-green`·`me-yellow` 표시를 더한다. 3~4명이면 `.game-info`에 `yut-many` 클래스를 붙인다.
  - 375px에서 가로 넘침이 없어야 한다.
  - 1280px에서는 상태 문구가 가운데 오는 지금 배치를 2명일 때 그대로 유지한다.
- 로비(`#room-panel`):
  - `#room-players`: 참가자 줄. 색 점 + 이름 + (방장)/(나).
  - `#room-start-btn`: 방장에게만 보이고, 2명 이상이면 켜진다. 누르면 `mpSession.send('start', {})`.
  - 방장이 아니면 `yut.lobby.waitHost` 문구를 보여 준다.
  - `countEl`은 `${seats.length} / 4`.
- `ui.onLobby(seats, host)`를 새로 만들고, `ui.onColor`는 네 자리를 처리하게 바꾼다.
- 오류 문구: `ROOM_FULL` → `online.err.roomFull4`. `ALREADY_STARTED`·`NOT_HOST`·`NEED_PLAYERS`도 더한다.
- 새 `lang.js` 키 (한 / 영):
  - `online.err.roomFull4`: '이미 4명이 모인 방입니다.' / 'This room already has four players.'
  - `online.err.alreadyStarted`: '이미 시작한 방입니다.' / 'This game has already started.'
  - `online.err.notHost`: '방장만 시작할 수 있습니다.' / 'Only the host can start.'
  - `online.err.needPlayers`: '2명 이상 모여야 시작할 수 있습니다.' / 'At least two players are needed to start.'
  - `yut.lobby.waitHost`: '방장이 시작하기를 기다리는 중입니다.' / 'Waiting for the host to start…'
  - `yut.lobby.start`: '시작' / 'Start'
  - `yut.lobby.host`: '방장' / 'Host'
- 메타 설명·og·JSON-LD의 "AI·2인 대전"을 "AI 대전, 최대 4명 온라인·같은 기기 대전" / "vs AI, or up to 4 players online or on one device"로 바꾼다.

- [ ] **1단계: 고치기**
- [ ] **2단계: 브라우저 확인** — `npm run build` 후 `.claude/launch.json`의 `worker-dev`(포트 8787)를 `preview_start`로 띄운다. 온라인 방은 워커가 있어야 하므로 `static-server`로는 안 된다.
  - 같은 기기 4명으로 한 판을 끝까지 둔다.
  - 온라인은 탭 3개로 방을 만들고 입장한다. 방장 '시작' → 한 바퀴 → 한 탭 '나가기' → 남은 둘이 계속 → 끝 → 재대결.
  - 375px·1280px 스크린샷을 찍고 콘솔 오류가 없는지 본다.
  - `/en/yut`에서 영어 문구를 확인한다(`node build-en.js` 뒤).

### Task 7: 1부 마무리 검사

- [ ] **1단계: 본문 FAQ 한 개 추가** — 한/영 FAQ와 FAQPage JSON-LD에 "몇 명까지 할 수 있나요?"를 넣는다. 답: 온라인·같은 기기 최대 4명, AI 대전은 1대1.
- [ ] **2단계: 전체 검사** — 아래를 모두 통과해야 한다.
  - `node build-en.js && npm run build`
  - `npm test`
  - `node scripts/design-check.mjs`, `node scripts/fx-check.mjs`
  - `node scripts/yut-engine-check.mjs`, `node scripts/yut-ai-check.mjs 2000`
  - `npm run smoke`
- [ ] **3단계: 날짜 확인** — `git diff page-dates.json`에서 `yut`만 바뀌어야 한다(본문 FAQ가 늘었으니 정상). 다른 페이지 날짜가 바뀌었으면 원인을 찾는다.
- [ ] **4단계: 사용자에게 보고하고 배포(커밋·푸시) 여부를 묻는다**

---

# 2부: 도깨비 윷

### Task 8: 공용 모듈 `yut-dokkaebi.mjs`

**파일:**
- 만들기: `yut-dokkaebi.mjs` (저장소 맨 위. 서버·브라우저·스크립트가 함께 쓴다)
- 고치기: `scripts/build-dist.mjs` (`COPY_EXT`에 `'.mjs'` 추가)
- 테스트: `test/yut-dokkaebi-core.spec.js`

**인터페이스 (모두 순수 함수):**
- 멍석은 정사각형 `MAT = 800` 단위이고 원점은 왼쪽 위다. `START = { x: 400, y: 760 }`
- `FRICTION = 0.96`, `MIN_SPEED = 0.2`(알까기와 같다), `VMIN = 2`, `VMAX = 36`, `WOBBLE_ANGLE`, `WOBBLE_POWER`(작업 9에서 정함. 처음 값 0.06, 0.06)
- `RESULTS`: `{빽도:{v:-1,name:'빽도'}, 도:{v:1,name:'도'}, 개:{…}, 걸:{…}, 윷:{v:4…}, 모:{v:5…}}`. `rollYut`이 주는 모양과 같다
- `ZONES`: 위에서부터 차례로 확인하는 사각형 목록. 처음 값은 아래와 같고, 작업 9에서 맞춘다.
  - 모 `[30,30]–[150,150]`
  - 윷 `[650,30]–[770,150]`
  - 걸 `y < 330`
  - 개 `330 ≤ y < 520`
  - 도 `520 ≤ y < 680`
  - 빽도 `y ≥ 680`
  - 멍석 밖(`x`나 `y`가 0 미만이거나 800 초과)은 낙이다.
- `zoneAt(x, y) → result | null`: null이 낙
- `isValidFlick(vx, vy) → boolean`: 둘 다 유한한 수이고 `VMIN² ≤ vx²+vy² ≤ VMAX²·(1+1e-9)`
- `wobble(vx, vy, r1, r2) → {vx, vy}`: `r1`·`r2`는 [0,1) 난수다.
  ```
  a = (2·r1 − 1)·WOBBLE_ANGLE;  k = 1 + (2·r2 − 1)·WOBBLE_POWER
  vx' = (vx − a·vy)·k;  vy' = (vy + a·vx)·k        // 작은 각 회전 근사, 삼각함수 없음
  ```
- `simulate(vx, vy, onStep?) → { x, y, frames, result }`: `START`에서 출발한다. 매 프레임 순서는 다음과 같다.
  1. `x += vx; y += vy`
  2. 멍석 밖이면 그 자리에서 멈추고 `result: null`
  3. `vx *= FRICTION; vy *= FRICTION`
  4. `vx²+vy² < MIN_SPEED²`면 멈춘다
  - 매 프레임 `onStep?.(x, y)`를 부르고, 최대 2000프레임. `result = zoneAt(x, y)`.
- `DOKKAEBI_CANDIDATES`: 1~24번 칸에서 0·5·10·15·22번을 뺀 20칸
- `placeDokkaebi(rand) → number[]`: `rand() < 0.5`면 4칸, 아니면 5칸. 후보에서 겹치지 않게 뽑아 오름차순으로 준다
- `CARDS = [{id:'again',w:3},{id:'fwd2',w:3},{id:'back1',w:2},{id:'swap',w:2},{id:'shield',w:2},{id:'leader',w:2},{id:'dud',w:2}]`
- `drawCard(r) → id`: `r`은 [0,1). 가중치 누적으로 고른다

- [ ] **1단계: 실패하는 테스트 쓰기** — `test/yut-dokkaebi-core.spec.js`
  - `같은 입력이면 같은 결과`: `simulate(3,-25)`를 두 번 돌리면 `x`·`y`·`frames`·`result`가 같다
  - `세기 0에 가까우면 빽도`: `simulate(0,-2).result.name === '빽도'`
  - `너무 세면 낙`: `simulate(0,-36).result === null`
  - (리뷰 초점 5) `isValidFlick`: `(0,-1.9)` false(톡 친 것), `(0,-2)` true, `(0,-36)` true, `(30,-30)` false(VMAX 초과), `(NaN,1)` false, `('3',1)` false
  - `wobble(0,-20,0.5,0.5)`은 `{vx:0, vy:-20}`(흔들림 0), `wobble(0,-20,1,1)`의 세기는 더 커진다
  - `placeDokkaebi`: 1000번 뽑아도 0·5·10·15·22번이 안 나오고, 개수는 4나 5이고, 겹치지 않는다
  - `drawCard`: `drawCard(0) === 'again'`, `drawCard(0.999) === 'dud'`, 1만 번 뽑았을 때 비율이 가중치와 ±2%p 안
- [ ] **2단계: 실패 확인** — `npx vitest run test/yut-dokkaebi-core.spec.js` → FAIL
- [ ] **3단계: 구현** — `scripts/build-dist.mjs`의 `COPY_EXT`에 `.mjs`를 넣는다
- [ ] **4단계: 통과 확인** — 같은 명령 → PASS. `npm run build` 후 `dist/yut-dokkaebi.mjs`가 있어야 한다. `npm run dev`에서 `curl -sI http://localhost:8787/yut-dokkaebi.mjs`의 `content-type`에 `javascript`가 들어 있어야 한다

### Task 9: 튕기기 분포 실측과 수치 맞추기

**파일:**
- 만들기: `scripts/yut-flick-stats.mjs`
- 고치기: `yut-dokkaebi.mjs` (`ZONES`·`WOBBLE_*`·`VMAX` 값만), `test/yut-dokkaebi-core.spec.js` (기준값 테스트 추가)

**정할 것 (설계 6장의 "실측으로 정한다"를 숫자로 박은 것):**
- 무작위 입력은 곧게 위로부터 ±60° 안의 고른 방향, 세기는 `[VMIN, VMAX]`에서 고르게, 그리고 흔들림을 적용한다. 이 스크립트 안에서만 삼각함수를 써도 된다. 목표:
  - 개가 가장 많다
  - 낙 ≤ 20%
  - 모+윷 ≤ 12%
- 모 겨냥은 흔들림 없이 모 구역 가운데에 멈추는 튕기기를 찾은 뒤 흔들림만 붙인다. 목표: 모 25~45%, 낙 ≥ 20%.
- 개 겨냥도 같은 방식이다. 목표: 개 ≥ 60%, 낙 ≤ 3%.
- 하나라도 벗어나면 `process.exit(1)`. 각 칸 표를 출력한다(2부 본문 실측 문단에 그대로 쓴다).

- [ ] **1단계: 스크립트 쓰기** — 시행 수는 인자로 받는다(기본 20000). 고정 씨앗 난수(간단한 mulberry32)를 써서 매번 같은 표가 나오게 한다.
- [ ] **2단계: 실행** — `node scripts/yut-flick-stats.mjs` → 처음 값으로는 실패할 수 있다
- [ ] **3단계: 목표를 모두 만족할 때까지 `ZONES`·`WOBBLE_*`·`VMAX` 조정** — 바꾼 값과 이유를 `yut-dokkaebi.mjs` 주석 한 줄에 남긴다
- [ ] **4단계: 기준값 고정** — 스크립트에 `--golden` 옵션을 둬서 정해진 입력 5개의 `simulate` 결과(`x`·`y`·`frames`·결과 이름)를 출력한다. 그 값을 `test/yut-dokkaebi-core.spec.js`의 `기준 입력 5개의 결과가 바뀌지 않는다`에 붙여 넣는다. 나중에 실수로 물리가 바뀌는 걸 잡기 위해서다
- [ ] **5단계: 확인** — `node scripts/yut-flick-stats.mjs`가 OK이고 `npx vitest run test/yut-dokkaebi-core.spec.js`가 PASS

### Task 10: 서버 — 규칙, 도깨비 칸 배치, 튕기기·주머니 메시지

**파일:**
- 고치기: `worker/yut.mjs` (`gameState`가 `nodes`를 붙임), `worker/yut-room.js` (`flick`·`draw` 추가), `worker/room.js` (`webSocketMessage`에 `'flick'`·`'draw'`)
- 테스트: `test/yut-dokkaebi.spec.js`

**인터페이스:**
- 가져다 쓰는 것: 작업 8의 `isValidFlick`·`wobble`·`simulate`·`placeDokkaebi`·`drawCard` (`import * as Dk from '../yut-dokkaebi.mjs'`)
- `gameState(rule, seats, rand)`: `rule`이 `'dokkaebi'`면 `nodes: Dk.placeDokkaebi(rand)`를 붙인다
- 브라우저 → 서버:
  - `{ type:'flick', vx, vy, seq }`
  - `{ type:'draw', seq }`
- 서버 → 모두:
  - `{ type:'flick', vx, vy, result, seq, turn }`: `vx`·`vy`는 흔들림이 붙은 값이고 `result`는 `RESULTS`의 항목이나 null
  - `{ type:'card', card, seq, turn }`
- 둘 다 `seq`를 하나 올리고, 차례는 넘기지 않는다(`onThrow`와 같다)
- 거절 사유: `SEQ_MISMATCH`, `NOT_YOUR_TURN`, `NOT_DOKKAEBI`(규칙이 기본 윷인 방), `BAD_FLICK`
- 난수는 `crypto.getRandomValues(new Uint32Array(n))` / 2³²로 만든다

- [ ] **1단계: 실패하는 테스트 쓰기** — `test/yut-dokkaebi.spec.js`. 방을 만들 때 `initialState:{rule:'dokkaebi'}`를 넣는다.
  - `시작하면 도깨비 칸 4~5개가 state.nodes로 온다, 금지 칸 없음`
  - `재대결하면 도깨비 칸을 다시 뽑는다`: 20번 돌려서 한 번이라도 다르면 통과
  - `flick은 모두에게 같은 결과를 보내고 차례는 그대로`: `result`는 null이거나 `name`이 여섯 가지 중 하나다. 받은 `vx`·`vy`로 `Dk.simulate`를 돌리면 같은 `result`가 나온다
  - `범위 밖 flick은 BAD_FLICK`(`vx:0, vy:-1`), `차례가 아니면 NOT_YOUR_TURN`, `기본 윷 방이면 NOT_DOKKAEBI`
  - `draw는 CARDS의 id 하나를 보낸다`
- [ ] **2단계: 실패 확인** — `npx vitest run test/yut-dokkaebi.spec.js` → FAIL
- [ ] **3단계: 구현**
- [ ] **4단계: 전체 통과 확인** — `npm test` → PASS

### Task 11: 엔진 — 도깨비 칸과 카드 7종

**파일:**
- 고치기: `yut.js`
- 검사: `scripts/yut-engine-check.mjs`에 추가

**인터페이스:**
- 가져다 쓰는 것: `window.YutFlick`(작업 13에서 `yut.html`이 `yut-dokkaebi.mjs`를 불러 넣는다. vm 검사에서는 문맥에 직접 넣는다)
- 만드는 것:
  - `this.rule: 'basic'|'dokkaebi'`, `this.nodes: number[]`
  - `reset()`: 로컬 도깨비 윷이면 `nodes = YutFlick.placeDokkaebi(Math.random)`
  - `players[k].shieldNode: number|null`
  - `executeMove(player, idx, value, fromCard = false)`: 반환값에 `dokkaebi`를 더한다. `rule`이 도깨비이고, `fromCard`가 아니고, 도착 칸이 완주가 아니면서 `nodes`에 있으면 true
  - 잡기: 도착 칸에서, 그 칸이 자기 `shieldNode`인 사람의 말은 건너뛴다
  - 보호막: 움직이는 묶음의 출발 칸이 `shieldNode`면 보호막이 따라가고, 완주하면 null. 주인 차례가 시작될 때(`endTurn`에서 `current`를 바꾼 직후) 그 주인의 `shieldNode = null`
  - `applyCard(card, key, node, choice) → { captured, finished }`: DOM을 건드리지 않는다. 효과는 아래 표와 같다
  - `swapTargets(key, node) → number[]`: 판 위(대기·완주 제외)의 다른 사람 말 칸. 보호막 칸은 뺀다
  - `leaderTarget(key) → { key, node } | null`: 나를 뺀 `order`에서 보호막이 아닌 판 위 말 중 `remaining(pos)`가 가장 작은 것. 같으면 `nextPlayer` 순서상 먼저 오는 사람
  - `stackOffset(node, key) → {dx, dy}`: 한 칸에 여러 사람 말이 함께 설 때 사람마다 위치를 비켜 준다. 2명이면 ±0.022W 좌우, 3~4명이면 2×2. `draw()`와 `tokenScreenPos()`가 같은 함수를 쓴다

| card | 효과 (대상 = `node`에 선 `key`의 묶음) |
|---|---|
| `again` | `canThrow = true` |
| `fwd2` | `executeMove(key, 묶음 첫 말, 2, true)`: 지름길 규칙 그대로, 잡으면 `canThrow = true`, 완주 가능 |
| `back1` | `executeMove(key, 묶음 첫 말, -1, true)`: 빽도와 같다(잡으면 한 번 더) |
| `swap` | `choice`가 `swapTargets` 안의 칸이면 내 묶음과 그 칸의 한 사람 묶음(`order` 순서상 첫 사람)이 자리를 바꾼다. 아무도 잡지 않는다. `choice`가 null이면 바꾸지 않는다 |
| `shield` | `players[key].shieldNode = node` |
| `leader` | `leaderTarget`의 묶음 전체가 `prevNode`로 한 칸 물러난다. 아무도 잡지 않는다(그 칸의 다른 말과 함께 선다). 대상이 없으면 아무 일 없음 |
| `dud` | 아무 일 없음 |

- 카드 이름 (한 / 영, 화면용 표는 `yut.js`에 둔다):
  - `again` 한 번 더! / Throw Again
  - `fwd2` 도깨비 발걸음 · 두 칸 앞으로 / Goblin Stride · +2
  - `back1` 헛발질 · 한 칸 뒤로 / Stumble · −1
  - `swap` 자리 바꾸기 / Swap Places
  - `shield` 도깨비 감투 · 다음 내 차례까지 안 잡힘 / Goblin Hat · Can't be caught
  - `leader` 도깨비 장난 · 선두 한 칸 뒤로 / Goblin Prank · Leader −1
  - `dud` 꽝 / Nothing

- [ ] **1단계: 실패하는 검사 쓰기** — `scripts/yut-engine-check.mjs`에 더한다.
  - 카드 7종 각각 효과 하나씩
  - `fwd2`로 19번 칸에서 완주하면 `done`이 오른다
  - `swap`의 대상에서 보호막 칸이 빠진다. `choice` null이면 그대로다
  - `leader`는 보호막 말을 건너뛰고 그다음 선두를 고른다
  - 도깨비 칸 도착은 `dokkaebi:true`, 지나가기만 하면 false, `fromCard`면 false, 기본 윷이면 false
  - (리뷰 초점 3) `보호막 칸 공존 잡기`: p2 보호막 묶음과 p3 말이 9번 칸에 함께 있을 때 p1이 9번에 도착하면 p3만 대기로 가고 p2는 남는다
  - 보호막은 주인 차례가 다시 오면 사라진다
- [ ] **2단계: 실패 확인** — `node scripts/yut-engine-check.mjs` → 실패
- [ ] **3단계: 구현**
- [ ] **4단계: 통과 확인** — `node scripts/yut-engine-check.mjs`, `node scripts/yut-ai-check.mjs 2000`(기본 윷 AI가 그대로인지) → OK

### Task 12: 엔진 — 멍석 화면, 던지기 흐름, 주머니 흐름, AI

**파일:**
- 만들기: `yut-mat.js` (멍석 그리기·드래그·재생만 맡는 고전 스크립트 클래스 `YutMat`)
- 고치기: `yut.js`
- 검사: `scripts/yut-engine-check.mjs`에 추가

**인터페이스:**
- `YutMat`(`yut-mat.js`):
  - `new YutMat(game)`: 같은 캔버스를 쓴다
  - `open({ interactive, onShot(vx, vy) })`
  - `play(vx, vy) → Promise`: `YutFlick.simulate`의 `onStep`으로 경로를 모아 프레임마다 그린다
  - `close()`
  - `draw()`: `game.view === 'mat'`일 때 `game.draw()`가 이걸 부른다
  - 드래그는 알까기와 같다. 당긴 방향의 반대로 날아가고, 당긴 길이 ÷ `0.35W`에 `VMAX`를 곱한 값이 세기다(크기는 `VMAX`에서 자른다). 당긴 길이가 `VMIN`에 못 미치면 아무것도 하지 않는다(리뷰 초점 5).
  - 포인터 이벤트로 만들고 `touch-action: none`을 단다. 판 클릭 처리기는 `view === 'mat'`이면 무시한다.
  - 멍석 그림: 구역마다 이름을 적고, 모·윷 구역은 작게, 바깥 테두리는 낙이라는 걸 보이게 한다. 색은 디자인 검사를 통과해야 한다.
- `yut.js`:
  - `this.view: 'board'|'mat'`
  - `applyThrowResult(r, opts)`: 지금의 `doThrow` 본문을 옮긴 것. `doThrow(sticks, opts)`는 `applyThrowResult(this.rollYut(sticks), opts)`가 된다. `r === null`(낙)이면 `canThrow = false`로 두고 "낙! 멍석 밖으로 나갔어요" / "Out! Off the mat"을 띄운다. 그 뒤는 지금의 "움직일 말이 없음" 분기와 같다(쌓인 결과가 있으면 옮기고, 없으면 턴을 넘긴다)
  - `onThrow()`: 도깨비 윷이면 멍석을 연다. 로컬은 `wobble(…, Math.random(), Math.random())`과 `simulate`로, 온라인은 `hooks.requestFlick(vx, vy)`로 보낸다
  - `applyServerFlick(vx, vy, result, mine)`: `mat.play(vx, vy)` 뒤 0.8초 결과를 보여 주고, 판으로 돌아가서 `applyThrowResult(result, { emit: mine })`
  - 주머니: `applyChosen`·`aiMove`에서 `executeMove(...).dokkaebi`가 true면 이 순서로 처리한다.
    1. `this.pouch = node`, `busy = true`.
    2. 온라인이면 `emitOnlineState()`(아직 내 차례로) → `hooks.requestDraw()`. 로컬이면 `resolveCard(YutFlick.drawCard(Math.random()))`.
  - `applyServerCard(card, mine)`: 둘 다 `#yut-card` 배너를 1.6초 띄운다. `mine`일 때만 `resolveCard(card)`
  - `resolveCard(card)`:
    - `swap`이고 대상이 있으면 `phase = 'selectSwap'`. 대상 칸을 반짝이고 `#yut-swap-skip` 버튼을 보여 준다. AI면 `aiSwapChoice`.
    - 그다음 `applyCard`, `pouch = null`, `busy = false` → 승리 확인 → `afterMovePhase()` → `emitOnlineState()`.
  - `resumePouch()`: `pouch != null`이고 내 차례인데 요청 중이 아니면 `hooks.requestDraw()`를 다시 보낸다. 어댑터 `setInputEnabled(game, true)`가 부른다(리뷰 초점 4)
  - AI:
    - `aiFlickTarget() → name`
      - 쉬움: 도·개·걸 중 무작위
      - 보통: 개·걸 중 `aiEvalNormal` 최선값이 큰 쪽
      - 어려움: 개·걸·윷·모마다 `AI_HIT.hard[name] × (그 결과로 둘 수 있는 최선 aiEvalHard 값)`이 가장 큰 쪽
    - `aiAim(name) → {vx, vy}`: 브라우저에서만 쓰므로 삼각함수를 써도 된다. 각도·세기 격자를 `simulate`로 훑어 흔들림 없이 그 구역 가운데에 가장 가깝게 멈추는 튕기기를 고른다(구역마다 한 번 계산해 기억). 거기에 난이도별 조준 오차(정규분포, 각도 rad / 세기 비율)를 붙인다: 쉬움 0.12/0.15, 보통 0.06/0.08, 어려움 0.03/0.04. 그 뒤 사람과 같은 `wobble`을 붙인다
    - `AI_HIT`: 난이도 × 구역 적중률 표. `scripts/yut-flick-stats.mjs --ai`가 `yut.js`를 vm으로 불러 재서 출력하고, 그 값을 붙여 넣는다
    - `aiSwapChoice(key, node) → number|null`: `remaining(내 칸) − remaining(상대 칸)`이 가장 큰 대상. 그 값이 0 이하이면 null(안 바꿈)

- [ ] **1단계: 실패하는 검사 쓰기** — `scripts/yut-engine-check.mjs`에 더한다.
  - `낙, 쌓인 결과 없음 → 턴 넘김`: 가짜 `setTimeout`으로 즉시 실행했을 때 `current`가 다음 사람
  - `낙, 쌓인 결과 있음 → 말 고르기 단계`
  - `낙이면 윷·모로 생긴 한 번 더가 없다`: `canThrow === false`
  - (리뷰 초점 4) `주머니 대기 중 복원 → 다시 요청`: `pouch: 9`, `current` = 나, `inputLocked = false`일 때 `resumePouch()`를 두 번 불러도 `hooks.requestDraw`는 한 번만 불린다
  - `aiSwapChoice`는 손해 보는 자리 바꾸기를 고르지 않는다
- [ ] **2단계: 실패 확인** — `node scripts/yut-engine-check.mjs`
- [ ] **3단계: 구현** — `yut-mat.js`를 만들고 `yut.js`를 고친다
- [ ] **4단계: AI 적중률 표 채우기** — `node scripts/yut-flick-stats.mjs --ai`의 출력을 `AI_HIT`에 넣는다. 확인 기준: 어려움의 모 적중률 > 보통 > 쉬움
- [ ] **5단계: 통과 확인** — `node scripts/yut-engine-check.mjs`, `node scripts/yut-flick-stats.mjs` → OK

### Task 13: 화면·온라인 연결

**파일:**
- 고치기: `yut.html`, `adapters/yut.js`, `lang.js`

**정할 것:**
- 규칙 고르기: 모드 카드의 첫 단계를 새 `yut-step-rule`로 한다.
  - 버튼은 `yut-rule-basic`(기본 윷 / Classic Yut, 설명 '전통 규칙 그대로' / 'Traditional rules')과 `yut-rule-dokkaebi`(도깨비 윷 / Dokkaebi Yut, 설명 '멍석에 튕기고 도깨비 주머니를 열어요' / 'Flick onto the mat, open goblin pouches')다.
  - 누르면 `yutGame.rule`을 정하고 `yut-step-mode`로 간다. '← 홈으로'는 규칙 단계로 옮기고, `yut-step-mode`에는 '← 뒤로'를 단다.
  - 링크로 들어온 사람(`?room=`)은 규칙 단계를 건너뛴다. 규칙은 방 상태에서 받는다.
- 온라인 방 만들기: `Multiplayer.start`에 `initialState: { rule: yutGame.rule }`를 넘긴다.
- 훅 연결:
  - `hooks.requestFlick = (vx, vy) => mpSession.send('flick', { vx, vy }, true)`
  - `hooks.requestDraw = () => mpSession.send('draw', {}, true)`
- 어댑터:
  - `serialize`에 `rule`·`nodes`·`pouch`·각 사람 `shieldNode`를 더한다.
  - `restore`는 그 값들을 되돌린다.
  - `onMessage(game, msg, myColor)`: `flick` → `applyServerFlick(msg.vx, msg.vy, msg.result, msg.turn === myColor)`, `card` → `applyServerCard(msg.card, msg.turn === myColor)`.
  - `setInputEnabled`는 켤 때 `game.resumePouch()`를 부른다.
- 스크립트: `<script src="yut-mat.js?v=1">`를 `yut.js` 앞에 넣는다. 그 뒤에 `<script type="module">import * as F from '/yut-dokkaebi.mjs?v=1'; window.YutFlick = F;</script>`를 넣는다. `yut.js`는 `YutFlick`을 던질 때·판 시작 때만 읽는다. 모듈은 페이지 파싱 직후 실행되므로 그때는 이미 있다.
- 새 DOM:
  - `#yut-card`: 카드 배너. `aria-live="polite"`, 카드 이름과 한 줄 설명.
  - `#yut-swap-skip`: '바꾸지 않기' / 'Don't swap'. `selectSwap` 단계에서만 보인다.
- 도깨비 윷일 때 던지기 버튼 문구는 '멍석에 튕기기 🎯' / 'Flick onto the mat 🎯'.
- 도깨비 칸 그림: 큰 칸·보통 칸과 한눈에 구별되는 색(보라 계열)에 작은 뿔 표시를 단다. 색 대비는 디자인 검사를 통과해야 한다.

- [ ] **1단계: 고치기**
- [ ] **2단계: 브라우저 확인** — `npm run build` → `preview_start`.
  - 같은 기기 도깨비 윷 3명으로 한 판을 끝까지 둔다. 카드 7종이 다 나올 때까지 하거나, 콘솔에서 `drawCard`를 바꿔 가며 확인한다.
  - AI 쉬움·어려움으로 각각 몇 턴씩 둔다.
  - 온라인은 탭 3개로 도깨비 윷을 둔다. 세 탭의 멍석 재생과 결과가 같아야 한다.
  - 주머니를 여는 중에 그 탭을 새로고침하면 다시 열려야 한다.
  - 멍석을 톡 치면 아무 일도 없어야 한다.
  - 375px(실제 터치 에뮬레이션)과 1280px 스크린샷, 콘솔 오류 없음, `/en/yut` 영어 문구.
- [ ] **3단계: 기본 윷이 그대로인지 확인** — 기본 윷 AI 대전과 온라인 2명을 한 판씩 둔다. 멍석·도깨비 칸·카드가 하나도 보이지 않아야 한다

### Task 14: 본문과 마무리

**파일:**
- 고치기: `yut.html` (한/영 본문, FAQ JSON-LD, 게임 방법 한 줄), `page-dates.json`(빌드가 갱신)

- [ ] **1단계: 본문 추가** — '자주 묻는 질문' 앞에 섹션 "도깨비 윷: 멍석에 튕기고 주머니를 여는 오목보드 윷놀이"를 넣는다(영어 짝: "Dokkaebi Yut: Flick, Then Open the Goblin Pouch"). 내용:
  - 던지는 법(당겨서 튕김, 흔들림, 빽도·낙)
  - 카드 7종 표
  - 작업 9의 실측 표: 무작위로 튕길 때와 모를 노릴 때의 결과 비율, 낙 비율. 이 사이트에서만 나오는 숫자다
  - FAQ 두 개: "도깨비 윷에서도 모가 잘 나오나요?", "온라인에서 튕긴 결과는 누가 정하나요?"(서버가 정해 모두에게 같은 결과)
  - 같은 FAQ를 JSON-LD에 넣고, 메타 설명에 '도깨비 윷'을 더한다
- [ ] **2단계: 전체 검사** — 작업 7의 2단계 명령을 모두 다시 돌리고, `node scripts/yut-flick-stats.mjs`도 더한다. 전부 통과해야 한다
- [ ] **3단계: 날짜 확인** — `git diff page-dates.json`에서 `yut`만 바뀌어야 한다
- [ ] **4단계: 사용자에게 보고하고 배포(커밋·푸시) 여부를 묻는다**

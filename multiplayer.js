// 온라인 방 대전 클라이언트. 게임 로직은 어댑터에 위임한다.
(function () {
  const GRACE_MS = 120000;
  const BACKOFF = [1000, 2000, 4000, 8000, 15000];

  function tokenKey(code) {
    return `omokboard.room.${code}`;
  }

  // 좌석 소유권은 "탭" 단위다. localStorage를 쓰면 같은 브라우저의 두 탭이
  // 토큰 하나를 공유해 서로 좌석을 뺏는다. sessionStorage는 새로고침엔 유지되고
  // 탭마다 분리되므로 재접속 요건을 만족하면서 충돌이 없다.
  const store = window.sessionStorage;

  window.Multiplayer = {
    // initialState: 방장이 시작 전에 고른 설정(예: 알까기 익스트림 장애물)이 있는
    // 게임만 넘긴다 — 첫 수가 오기 전에 입장한 쪽도 같은 초기 상태를 봐야 하므로.
    start({ gameId, game, adapter, ui, initialState }) {
      const session = {
        gameId, game, adapter, ui, initialState,
        code: null, color: null, seq: 0,
        ws: null, attempt: 0, closedByUs: false, graceUntil: 0,
      };

      const joinCode = new URLSearchParams(location.search).get('room');
      if (joinCode) {
        session.code = joinCode.toUpperCase();
        connect(session);
      } else {
        createRoom(session);
      }

      // 대국 종료 후 명시적 액션. 끊김 재접속과는 별개 경로다.
      session.leave = () => {
        session.closedByUs = true; // close 핸들러가 재접속을 시도하지 않도록
        try { session.ws.send(JSON.stringify({ type: 'leave' })); } catch { /* 이미 끊김 */ }
        try { session.ws.close(); } catch { /* no-op */ }
      };
      session.rematch = () => {
        try { session.ws.send(JSON.stringify({ type: 'rematch' })); } catch { /* no-op */ }
      };
      // 윷놀이처럼 난수가 필요한 게임: 서버가 윷가락을 뽑아 양쪽에 뿌려준다.
      // 클라이언트가 직접 뽑으면 조작할 수 있어서 서버에 요청만 보낸다.
      session.throwDice = () => {
        session.seq += 1;
        try { session.ws.send(JSON.stringify({ type: 'throw', seq: session.seq })); } catch { /* no-op */ }
      };
      // 서버가 판정하는 게임 전용 메시지(숫자야구의 secret/guess). withSeq면 차례를 쓰는 행동이라 seq를 올린다.
      session.send = (type, payload, withSeq) => {
        if (withSeq) session.seq += 1;
        const msg = withSeq ? { type, seq: session.seq, ...payload } : { type, ...payload };
        try { session.ws.send(JSON.stringify(msg)); } catch { /* no-op */ }
      };

      return session;
    },
  };

  async function createRoom(session) {
    const res = await fetch('/api/room', {
      method: 'POST',
      body: JSON.stringify({ gameId: session.gameId, initialState: session.initialState }),
    });
    if (!res.ok) return session.ui.onError('CREATE_FAILED');
    const data = await res.json();
    session.code = data.code;
    store.setItem(tokenKey(data.code), data.token);
    session.ui.onCode(data.code, shareUrl(data.code));
    connect(session);
  }

  function shareUrl(code) {
    return `${location.origin}${location.pathname}?room=${code}`;
  }

  function connect(session) {
    const token = store.getItem(tokenKey(session.code)) || '';
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/api/room/${session.code}${token ? `?token=${token}` : ''}`;
    const ws = new WebSocket(url);
    session.ws = ws;

    ws.addEventListener('open', () => {
      session.attempt = 0;
      session.ui.onStatus('connected');
    });

    ws.addEventListener('message', (e) => handle(session, JSON.parse(e.data)));

    ws.addEventListener('close', (e) => {
      if (session.closedByUs) return;
      // 서버가 "더 새 연결로 교체됨"이라 알려준 경우엔 재접속하면 안 된다.
      // 재접속하면 서로 밀어내는 무한 루프가 된다.
      if (e && e.reason === 'REPLACED') {
        session.closedByUs = true;
        session.ui.onError('REPLACED');
        return;
      }
      scheduleReconnect(session);
    });
  }

  function scheduleReconnect(session) {
    if (!session.graceUntil) session.graceUntil = Date.now() + GRACE_MS;
    if (Date.now() > session.graceUntil) {
      return session.ui.onStatus('finished', { reason: 'DISCONNECTED' });
    }
    const wait = BACKOFF[Math.min(session.attempt, BACKOFF.length - 1)];
    session.attempt++;
    session.ui.onStatus('reconnecting', { wait });
    setTimeout(() => connect(session), wait);
  }

  function handle(session, msg) {
    const { game, adapter, ui } = session;

    switch (msg.type) {
      case 'joined':
        session.color = msg.color;
        session.seq = msg.seq;
        session.graceUntil = 0;
        if (msg.token) store.setItem(tokenKey(session.code), msg.token);
        // state.turn은 착수 시점(턴 전환 전) 값이라 한 수 밀린다. 서버 turn으로 덮어쓴다.
        // secret: 숫자야구에서 재접속한 사람에게만 오는 자기 숫자 (다른 게임은 없음)
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn || msg.state.turn, secret: msg.secret });
        bindLocalMoves(session);
        ui.onCode(session.code, shareUrl(session.code));
        ui.onColor(msg.color);
        // 2~4명 방(윷놀이): 참가자 목록과 방장. 판 상태에는 서버가 seats를 따로 넣어 둔다.
        if (msg.seats) ui.onLobby?.(msg.seats, msg.host);
        ui.onStatus(msg.status, { color: msg.color });
        // startTimer는 턴제 카운트다운이 있는 게임(오목 등)만 구현한다 — 없는 게임은 조용히 스킵.
        if (msg.status === 'playing') game.startTimer?.();
        updateInput(session);
        break;

      case 'move':
        session.seq = msg.seq;
        game.startTimer?.(); // 서버가 턴을 넘겼으니 30초 카운트다운을 새로 시작(지원하는 게임만)
        // 내가 둔 수가 되돌아온 경우엔 이미 화면에 반영돼 있다.
        if (msg.move && msg.move.by !== session.color) {
          // applyMove가 즉시 끝나는 게임(대부분)은 undefined를 반환해도
          // Promise.resolve가 바로 다음 마이크로태스크에 풀어주므로 그대로 동작한다.
          // 알까기처럼 반영이 비동기(물리 재생)인 게임은 Promise를 반환해,
          // 실제로 재생이 끝나 턴이 넘어간 뒤에야 입력 잠금을 계산하게 한다 —
          // 안 그러면 아직 안 넘어간 턴 기준으로 잠겨서 내 차례가 와도 드래그가 안 먹는다.
          Promise.resolve(adapter.applyMove(game, msg.move)).then(() => updateInput(session));
        } else {
          updateInput(session);
        }
        break;

      case 'throw':
        // 서버가 뽑아준 윷가락. 해석(도·개·걸·윷·모·빽도)과 규칙 처리는
        // 어댑터가 게임 쪽에 맡긴다 — 서버는 난수만 책임진다.
        session.seq = msg.seq;
        adapter.applyThrow?.(game, msg.sticks, msg.turn === session.color);
        updateInput(session);
        break;

      case 'timeout':
        // 시간 초과로 서버가 직접 턴을 넘긴 경우. 실제 착수가 없었으므로
        // applyMove는 부르지 않고 턴 표시와 카운트다운만 갱신한다.
        // room.js가 턴 타이머를 지원하는 게임에만 이 메시지를 보내므로,
        // currentTurn을 직접 대입할 수 있는 게임(오목 등)에서만 발생한다.
        session.seq = msg.seq;
        game.currentTurn = msg.turn;
        game.updateUI?.();
        game.startTimer?.();
        updateInput(session);
        break;

      case 'rejected':
        // 서버가 권위. 받은 상태로 되돌린다.
        session.seq = msg.seq;
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn || msg.state.turn });
        updateInput(session);
        ui.onError(msg.reason);
        break;

      case 'opponent':
        ui.onStatus(msg.event === 'left' ? 'opponent_left' : 'opponent_back');
        break;

      case 'status':
        // 상대가 "나가기"로 방을 떠난 경우: 새 상대를 기다리는 화면으로 돌아간다.
        // 지난 판이 화면에 남아있지 않도록 여기서 로컬 보드도 함께 비운다.
        if (msg.reason === 'OPPONENT_LEFT_ROOM') {
          session.seq = 0;
          game.resetGame();
        }
        ui.onStatus(msg.status, msg);
        // 정원이 차서 playing으로 바뀐 순간(상대가 막 들어온 쪽)에도 카운트다운 시작
        // (startTimer는 오목 등 카운트다운이 있는 게임만 구현 — 없는 게임은 스킵)
        if (msg.status === 'playing') game.startTimer?.();
        updateInput(session);
        break;

      // ─── 2~4명 방(윷놀이) 전용 ───
      case 'lobby':
        ui.onLobby?.(msg.seats, msg.host);
        break;

      case 'start':
        // 방장이 시작을 눌렀다. 서버가 정한 참가자·첫 차례로 새 판을 차린다.
        session.seq = 0;
        game.resetGame();
        adapter.restore(game, { ...msg.state, turn: msg.turn });
        ui.onStatus('playing');
        updateInput(session);
        break;

      case 'removed':
        // 판 중에 한 사람이 빠졌다(나가기·유예 만료). 남은 사람끼리 계속한다.
        if (msg.seq != null) session.seq = msg.seq;
        adapter.onRemoved?.(game, msg.seat, msg.turn);
        updateInput(session);
        break;

      case 'rematch_wait':
        // 이 메시지는 항상 "상대방"이 요청했다는 뜻이다(내 요청은 나에게 되돌아오지 않는다).
        ui.onRematchWait();
        break;

      case 'rematch_start':
        session.seq = 0;
        game.resetGame();
        // 숫자야구처럼 서버가 새 판 상태(자릿수·선공)를 정해 주는 게임
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn });
        ui.onRematchStart();
        updateInput(session);
        break;

      case 'error':
        session.closedByUs = true;
        ui.onError(msg.code);
        break;

      default:
        // 서버가 판정하는 게임 전용 메시지(숫자야구 bb_ready/bb_guess)는 어댑터가 처리한다.
        if (!adapter.onMessage) break;
        if (msg.seq != null) session.seq = msg.seq;
        adapter.onMessage(game, msg, session.color);
        updateInput(session);
    }
  }

  function updateInput(session) {
    const myTurn = session.game.currentTurn === session.color;
    session.adapter.setInputEnabled(session.game, myTurn);
  }

  function bindLocalMoves(session) {
    session.adapter.onLocalMove(session.game, (move) => {
      move.by = session.color;
      session.seq += 1;
      session.ws.send(JSON.stringify({ type: 'move', move, seq: session.seq }));
      // 여기서 updateInput을 부르면 안 된다. 이 훅은 placeStone이 턴을 넘기기 "전"에
      // 실행되므로 잠금 계산이 한 수 밀린다. 서버가 move를 되돌려줄 때 갱신한다.
      session.adapter.setInputEnabled(session.game, false);
    });
  }
})();

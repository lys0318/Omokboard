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
        awaiting: 0, // 서버 답을 기다리는 요청(던지기·튕기기 등)의 번호. 0이면 없음
        status: 'waiting', ready: {},
        ws: null, attempt: 0, closedByUs: false, graceUntil: 0,
      };

      const joinCode = new URLSearchParams(location.search).get('room');
      if (joinCode) {
        session.code = joinCode.toUpperCase();
        connect(session);
      } else {
        createRoom(session).catch(() => ui.onError('CREATE_FAILED'));
      }

      // 대국 종료 후 명시적 액션. 끊김 재접속과는 별개 경로다.
      session.leave = () => {
        if (session.code) store.removeItem(tokenKey(session.code));
        session.closedByUs = true; // close 핸들러가 재접속을 시도하지 않도록
        clearTimeout(session.retry);
        clearInterval(session.countdown);
        try { session.ws.send(JSON.stringify({ type: 'leave' })); } catch { /* 이미 끊김 */ }
        try { session.ws.close(); } catch { /* no-op */ }
      };
      session.rematch = () => {
        if (session.status !== 'finished' || session.ws.readyState !== WebSocket.OPEN) return;
        session.ready[session.color] = true;
        try { session.ws.send(JSON.stringify({ type: 'rematch' })); } catch { /* no-op */ }
      };
      // 윷놀이처럼 난수가 필요한 게임: 서버가 윷가락을 뽑아 양쪽에 뿌려준다.
      // 클라이언트가 직접 뽑으면 조작할 수 있어서 서버에 요청만 보낸다.
      session.throwDice = () => session.send('throw', {}, true);
      // 서버가 판정하는 게임 전용 메시지(숫자야구의 secret/guess). withSeq면 차례를 쓰는 행동이라 seq를 올린다.
      session.send = (type, payload, withSeq) => {
        if (session.ws?.readyState !== WebSocket.OPEN ||
            session.status !== (type === 'start' ? 'waiting' : 'playing')) return;
        if (withSeq) session.seq += 1;
        const msg = withSeq ? { type, seq: session.seq, ...payload } : { type, ...payload };
        try { session.ws.send(JSON.stringify(msg)); } catch { /* no-op */ }
        // 답이 와야 결과를 아는 요청은 그때까지 잠근다. 두 번 누르면 두 번째가 거절되면서 던지기 전 판으로 되돌아간다
        if (withSeq && type !== 'move') {
          session.awaiting = session.seq;
          adapter.setInputEnabled(game, false);
        }
      };

      // 일부 게임은 연출이 끝난 뒤에 결과 창을 연다. 그 시점에도 재대결 표시를 복구한다.
      const onGameOver = game.onGameOver;
      game.onGameOver = () => {
        onGameOver?.();
        showReady(session);
      };
      return session;
    },
  };

  async function createRoom(session) {
    const res = await fetch('/api/room', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ gameId: session.gameId, initialState: session.initialState }),
    });
    if (res.status === 429) return setStatus(session, 'finished', { reason: 'RATE_LIMITED' });
    if (!res.ok) return session.ui.onError('CREATE_FAILED');
    const data = await res.json();
    session.code = data.code;
    store.setItem(tokenKey(data.code), data.token);
    // 초대한 쪽도 같은 탭에서 새로고침하면 입장 경로를 다시 탄다.
    history.replaceState(history.state, '', shareUrl(data.code));
    session.ui.onCode(data.code, shareUrl(data.code));
    connect(session);
  }

  function shareUrl(code) {
    return `${location.origin}${location.pathname}?room=${code}`;
  }

  function connect(session) {
    if (session.closedByUs) return;
    const token = store.getItem(tokenKey(session.code));
    const proto = location.protocol === 'https:' ? 'wss' : 'ws';
    const url = `${proto}://${location.host}/api/room/${session.code}`;
    const ws = new WebSocket(url);
    session.ws = ws;
    ws.addEventListener('open', () => ws.send(JSON.stringify({ type: 'join', token })));

    ws.addEventListener('message', (e) => handle(session, JSON.parse(e.data)));

    ws.addEventListener('close', (e) => {
      if (session.closedByUs || session.ws !== ws) return;
      // 서버가 "더 새 연결로 교체됨"이라 알려준 경우엔 재접속하면 안 된다.
      // 재접속하면 서로 밀어내는 무한 루프가 된다.
      if (e.code === 1008 && e.reason !== 'REPLACED') {
        session.closedByUs = true;
        return setStatus(session, 'finished', { reason: e.reason === 'RATE_LIMITED' ? 'RATE_LIMITED' : 'DISCONNECTED' });
      }
      if (e && e.reason === 'REPLACED') {
        session.closedByUs = true;
        setStatus(session, 'finished');
        session.ui.onError('REPLACED');
        return;
      }
      scheduleReconnect(session);
    });
  }

  function scheduleReconnect(session) {
    if (!session.graceUntil) session.graceUntil = Date.now() + GRACE_MS;
    if (Date.now() >= session.graceUntil) {
      return setStatus(session, 'finished', { reason: 'DISCONNECTED' });
    }
    const wait = BACKOFF[Math.min(session.attempt, BACKOFF.length - 1)];
    session.attempt++;
    setStatus(session, 'reconnecting', { endsAt: session.graceUntil });
    session.retry = setTimeout(() => {
      if (Date.now() >= session.graceUntil) return setStatus(session, 'finished', { reason: 'DISCONNECTED' });
      connect(session);
    }, Math.min(wait, session.graceUntil - Date.now()));
  }

  function showReady(session) {
    const prefix = session.gameId === 'ultimate' ? 'uttt-' : '';
    const btn = document.getElementById(prefix + 'online-rematch-btn');
    btn.disabled = !!session.ready[session.color];
    if (btn.disabled) {
      document.getElementById(prefix + 'online-endgame-status').textContent = window.i18n.t('online.rematchWaitingSelf');
    } else if (Object.values(session.ready).some(Boolean)) session.ui.onRematchWait();
  }

  // 방 전체에 온 답. 그 뒤에 보낸 내 행동이 아직 가는 중이면 번호를 되돌리거나 잠금을 풀지 않는다
  function ack(session, seq) {
    session.seq = Math.max(session.seq, seq);
    if (seq >= session.awaiting) session.awaiting = 0;
  }

  function setStatus(session, status, info = {}) {
    session.status = status;
    session.awaiting = 0;
    clearInterval(session.countdown);
    clearTimeout(session.hidePanel);
    const panel = document.getElementById('room-panel');
    const label = document.getElementById('room-status');
    const hasResult = status === 'finished' && info.result;
    panel.classList.toggle('connection-notice', status !== 'playing' && status !== 'waiting' && !hasResult);
    if (status !== 'playing') session.game.stopTimer?.();
    if (hasResult) {
      panel.classList.add('hidden');
    } else {
      session.ui.onStatus(status, info);
      if (status === 'playing') {
        session.hidePanel = setTimeout(() => panel.classList.add('hidden'), 700);
        session.game.startTimer?.(info.turnDeadline);
      } else {
        panel.classList.remove('hidden');
        if (status === 'finished' && info.reason) label.textContent = window.i18n.t('online.' + info.reason);
        if (info.endsAt) {
          const message = label.textContent;
          const tick = () => {
            const left = Math.max(0, Math.ceil((info.endsAt - Date.now()) / 1000));
            label.textContent = message + ' (' + Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0') + ')';
            if (!left) clearInterval(session.countdown);
          };
          session.countdown = setInterval(tick, 1000);
          tick();
        }
      }
    }
    updateInput(session);
  }

  function handle(session, msg) {
    const { game, adapter, ui } = session;

    switch (msg.type) {
      case 'joined':
        // 끊긴 사이 새 판이 시작되면 이전 결과 창과 입력 상태를 버린다.
        if (session.color && !msg.result) {
          game.resetGame();
          ui.onRematchStart();
        }
        session.attempt = 0;
        session.ready = msg.rematchReady ?? {};
        session.color = msg.color;
        game.myColor = msg.color; // 결과 창이 내 기준으로 승리/패배를 고른다
        session.seq = msg.seq;
        session.graceUntil = 0;
        if (msg.token) store.setItem(tokenKey(session.code), msg.token);
        // 시간 초과나 퇴장으로 바뀐 차례도 반영한다.
        // secret: 숫자야구에서 재접속한 사람에게만 오는 자기 숫자 (다른 게임은 없음)
        ui.onColor(msg.color);
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn || msg.state.turn, secret: msg.secret, reveal: msg.reveal });
        else if (session.gameId === 'omok') {
          game.currentTurn = msg.turn;
          game.updateUI();
        }
        bindLocalMoves(session);
        ui.onCode(session.code, shareUrl(session.code));
        // 2~4명 방(윷놀이): 참가자 목록과 방장. 판 상태에는 서버가 seats를 따로 넣어 둔다.
        if (msg.seats) ui.onLobby?.(msg.seats, msg.host);
        setStatus(session, msg.status, msg);
        if (msg.status === 'playing' && msg.pending) handle(session, msg.pending);
        if (msg.result) {
          adapter.restoreResult?.(game, msg.result);
          showReady(session);
        }
        break;

      case 'move':
        ack(session, msg.seq);
        if (msg.result) setStatus(session, 'finished', msg);
        else game.startTimer?.();
        // 결과를 서버가 정하는 게임(볼링): 연출이 끝나면 보여 줄 판을 건넨다
        if (msg.move?.by === session.color) adapter.confirm?.(game, { ...msg.move.state, turn: msg.turn });
        // 내가 둔 수가 되돌아온 경우엔 이미 화면에 반영돼 있다. 그래도 서버와 어긋났으면 서버 판으로 맞춘다
        if (msg.move?.by === session.color && (session.gameId === 'alkkagi'
            || (msg.seq === session.seq && adapter.differs?.(game, { ...msg.move.state, turn: msg.turn })))) {
          adapter.restore(game, { ...msg.move.state, turn: msg.turn });
        }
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
        // 던지기 연출 뒤 서버가 같은 결과로 판을 갱신한다.
        ack(session, msg.seq);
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
        session.awaiting = 0;
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn || msg.state.turn });
        else {
          game.resetGame();
          if (session.gameId === 'omok') { game.currentTurn = msg.turn; game.updateUI(); }
        }
        if (session.status !== 'playing') game.stopTimer?.();
        updateInput(session);
        if (msg.reason !== 'NOT_PLAYING') ui.onError(msg.reason);
        break;

      case 'status':
        // 상대가 "나가기"로 방을 떠난 경우: 새 상대를 기다리는 화면으로 돌아간다.
        // 지난 판이 화면에 남아있지 않도록 여기서 로컬 보드도 함께 비운다.
        if (msg.reason === 'OPPONENT_LEFT_ROOM') {
          session.seq = 0;
          session.ready = {};
          game.resetGame();
        }
        if (msg.reason === 'ROOM_EXPIRED') session.closedByUs = true;
        // 윷·딱지 연출 도중 끊기면 마지막 확정 판에서 동일한 서버 난수로 이어 간다.
        // 상대가 방을 떠났을 때는 새 상대도 받을 시작 판이 온다.
        if (msg.state && msg.status !== 'paused') {
          session.seq = msg.seq;
          adapter.restore(game, { ...msg.state, turn: msg.turn });
        }
        setStatus(session, msg.status, msg);
        if (msg.status === 'playing' && msg.pending) handle(session, msg.pending);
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
        setStatus(session, 'playing');
        break;

      case 'removed':
        // 판 중에 한 사람이 빠졌다(나가기·유예 만료). 남은 사람끼리 계속한다.
        if (msg.seq != null) session.seq = msg.seq;
        delete session.ready[msg.seat];
        adapter.onRemoved?.(game, msg.seat, msg.turn);
        updateInput(session);
        break;

      case 'rematch_wait':
        // 이 메시지는 항상 "상대방"이 요청했다는 뜻이다(내 요청은 나에게 되돌아오지 않는다).
        session.ready[msg.color] = true;
        showReady(session);
        break;

      case 'rematch_start':
        session.seq = 0;
        session.ready = {};
        game.resetGame();
        // 숫자야구처럼 서버가 새 판 상태(자릿수·선공)를 정해 주는 게임
        if (msg.state) adapter.restore(game, { ...msg.state, turn: msg.turn });
        ui.onRematchStart();
        setStatus(session, msg.status ?? 'playing', msg);
        break;

      case 'error':
        session.closedByUs = true;
        setStatus(session, 'finished');
        if (msg.code === 'INVALID_TOKEN') {
          store.removeItem(tokenKey(session.code));
          return setStatus(session, 'finished', { reason: 'INVALID_TOKEN' });
        }
        ui.onError(msg.code);
        break;

      default:
        // 서버가 판정하는 게임 전용 메시지(숫자야구 bb_ready/bb_guess)는 어댑터가 처리한다.
        if (!adapter.onMessage) break;
        if (msg.type === 'bb_guess' && msg.result) setStatus(session, 'finished', msg);
        if (msg.seq != null) ack(session, msg.seq);
        adapter.onMessage(game, msg, session.color);
        updateInput(session);
    }
  }

  function updateInput(session) {
    const choosingSecret = session.gameId === 'number-baseball' && session.game.phase === 'setup';
    const myTurn = session.status === 'playing' && !session.awaiting && (choosingSecret || session.game.currentTurn === session.color);
    session.adapter.setInputEnabled(session.game, myTurn);
  }

  function bindLocalMoves(session) {
    session.adapter.onLocalMove(session.game, (move) => {
      // 서버는 행동만 받아 판을 재구성한다. 브라우저의 판·차례·결과를 보내지 않는다.
      const { state, nextTurn, finished, by, ...action } = move;
      session.send('move', { move: action }, true);
      // 여기서 updateInput을 부르면 안 된다. 이 훅은 placeStone이 턴을 넘기기 "전"에
      // 실행되므로 잠금 계산이 한 수 밀린다. 서버가 move를 되돌려줄 때 갱신한다.
      session.adapter.setInputEnabled(session.game, false);
    });
  }
})();

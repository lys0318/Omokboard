// 윷놀이 어댑터: 서버 프로토콜과 YutGame 사이를 잇는다.
//
// 다른 게임과 두 가지가 다르다.
// 1) 난수: 윷 던지기는 클라이언트가 뽑으면 조작할 수 있어서, 서버가 윷가락
//    4개의 앞뒤만 뽑아 양쪽에 뿌린다(room.js의 throw 메시지). 도·개·걸·윷·모·
//    빽도 해석과 이동 규칙은 다른 게임처럼 클라이언트가 그대로 처리한다.
// 2) 한 턴에 여러 행동: 윷/모가 나오면 또 던지고, 말을 잡아도 또 던지고,
//    쌓인 결과 수만큼 말을 옮긴다. 그래서 "1수 = 1턴"이 아니다. 행동이 끝난
//    시점의 판 상태를 통째로 보내고 받는 쪽은 그대로 반영한다(규칙 재계산 없이) —
//    턴이 넘어가는지는 move.nextTurn으로 명시한다(리버시·점잇기와 같은 방식).
//
// 방(DO) 좌석은 2~4개다: 'black'·'white'·'green'·'yellow' == p1(빨강)·p2(파랑)·p3(초록)·p4(노랑).
// 대응표 YUT_SEAT·YUT_KEY_OF는 yut.js에 있다. 판 상태의 seats(참가자 목록)는 서버가 정한다.
(function () {
  window.OmokboardAdapters = window.OmokboardAdapters || {};

  function serializeState(game) {
    const players = {};
    for (const k of YUT_KEYS) players[k] = { tokens: game.players[k].tokens.slice(), done: game.players[k].done, shieldNode: game.players[k].shieldNode ?? null };
    return {
      rule: game.rule,
      nodes: game.nodes.slice(),
      traps: game.traps,
      trapHit: game.trapHit, // 방금 걸린 함정: 받은 쪽도 알림을 띄운다
      pouch: game.pouch, // 주머니를 연 채로 보낸 상태: 받은 쪽이 새로고침해도 카드를 다시 요청한다
      players,
      results: game.results.map((r) => ({ ...r })),
      canThrow: game.canThrow,
      phase: game.phase,
      turn: YUT_SEAT[game.current],
      seats: game.order.map((k) => YUT_SEAT[k]),
    };
  }

  function applyState(game, state) {
    if (!state) return;
    // 로비·시작 상태(말 위치가 아직 없음): 방이 정한 참가자·첫 차례로 새 판을 차린다.
    if (!state.players) { game.setupOnline(state); return; }
    for (const k of YUT_KEYS) {
      const p = state.players[k];
      game.players[k] = { tokens: p ? p.tokens.slice() : [YUT_WAIT, YUT_WAIT, YUT_WAIT, YUT_WAIT], done: p ? p.done : 0, shieldNode: p?.shieldNode ?? null };
    }
    // 재생 중인 멍석·카드 선택은 새 상태로 덮는다(상태가 이미 그 뒤를 담고 있다)
    game.gameNo++;
    game.clearDokkaebi();
    game.rule = state.rule === 'dokkaebi' ? 'dokkaebi' : 'basic';
    game.nodes = (state.nodes || []).slice();
    game.traps = (state.traps || []).map((t) => ({ ...t }));
    if (state.trapHit) game.showTrapBanner(state.trapHit);
    game.pouch = state.pouch ?? null;
    game.order = state.seats && state.seats.length ? state.seats.map((s) => YUT_KEY_OF[s]) : ['p1', 'p2'];
    game.results = (state.results || []).map((r) => ({ ...r }));
    game.canThrow = state.canThrow;
    const last = game.results.at(-1);
    const bonus = game.canThrow && (last?.name === '윷' || last?.name === '모');
    game.throwResultEl.textContent = last
      ? (game.en ? game.engName(last.name) : last.name) + ' (' + last.v + ')' + (bonus ? (game.en ? ' — throw again!' : ' — 한 번 더!') : '')
      : '';
    game.phase = state.phase;
    // state.turn은 multiplayer.js가 서버 turn(좌석 이름)으로 덮어써서 넘긴다.
    game.current = YUT_KEY_OF[state.turn] || game.order[0];
    // 주머니를 연 상태면 카드가 올 때까지 입력을 막는다(카드는 서버가 뽑아 보낸다)
    game.busy = game.pouch != null;
    // 상대가 고르던 중간 선택은 내 화면에 남기지 않는다.
    game.selectedToken = null;
    game.destOptions = [];
    game.updateGlow();
    game.draw();
    game.updateStatus();
    game.updateThrowBtn();
    // 받은 쪽에서도 완주 판정을 해줘야 승리 화면이 뜬다(보낸 쪽은 이미 처리됨).
    if (!game.isGameOver) game.checkWin();
  }

  window.OmokboardAdapters.yut = {
    id: 'yut',
    serverChecks: ['turn'],

    serialize: serializeState,
    restore: applyState,

    applyMove(game, move) {
      applyState(game, move.state);
    },

    // 판 중에 한 사람이 빠졌다. 차례가 넘어갔으면 서버가 정한 다음 사람으로.
    onRemoved(game, seat, turn) {
      game.removePlayer(YUT_KEY_OF[seat], YUT_KEY_OF[turn]);
    },

    // 서버가 뽑아준 윷가락. 양쪽 다 반영해서 던진 결과를 같이 본다.
    // mine이면(내 차례면) 움직일 말이 없어 턴이 끝나는 경우 상대에게 알려야 한다.
    applyThrow(game, sticks, mine) {
      game.applyServerThrow(sticks, mine);
    },

    // 도깨비 윷: 서버가 흔들림을 더한 튕김(flick)과 주머니에서 뽑은 카드(card). 모두가 같은 장면을 본다.
    onMessage(game, msg, myColor) {
      if (msg.type === 'flick') game.applyServerFlick(msg.vx, msg.vy, msg.result, msg.turn === myColor);
      else if (msg.type === 'card') game.applyServerCard(msg.card, msg.turn === myColor);
    },

    onLocalMove(game, cb) {
      game.hooks.afterMove = (m) => cb({
        nextTurn: m.nextTurn,
        state: serializeState(game),
      });
    },

    setInputEnabled(game, on) {
      game.inputLocked = !on;
      if (on) game.resumePouch();
      game.updateThrowBtn();
      game.updateGlow();
      game.updateStatus();
      game.draw();
    },
  };
})();

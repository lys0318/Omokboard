import { YUT_KEYS, YUT_KEY_OF, YUT_WAIT } from '../yut-rules.mjs';
// 윷놀이 어댑터: 서버 프로토콜과 YutGame 사이를 잇는다.
//
// 서버가 던진 결과와 플레이어의 선택으로 판을 계산한다. 좌석과 말의 대응은 yut-rules.mjs를 공유한다.
(function () {
  window.OmokboardAdapters = window.OmokboardAdapters || {};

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
    game.renderResults();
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

    restore: applyState,

    // 내 화면의 판이 서버 판과 다른가(multiplayer.js가 내 행동의 답을 받았을 때 확인한다)
    differs(game, state) {
      return JSON.stringify([game.players, game.results, game.canThrow, game.traps, game.currentTurn])
        !== JSON.stringify([state.players, state.results, state.canThrow, state.traps, state.turn]);
    },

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
      game.hooks.afterMove = cb;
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

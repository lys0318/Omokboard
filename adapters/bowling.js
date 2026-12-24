// 볼링 어댑터: 서버 프로토콜과 BowlingGame 사이를 잇는다.
//
// 던진 값(x·to·v·spin)만 보낸다. 서버와 두 브라우저가 같은 핀에 같은 계산(bowling-core.mjs)을 하므로 같은 장면이 나온다.
// 서버는 던지는 즉시 결과와 차례를 정한다. 화면은 공이 멈춘 뒤 그 판을 보여 주므로, 한쪽 창이 가려져도 상대가 기다리지 않는다.
// 좌석: 'black' = 빨강(방장, 첫 판 선공), 'white' = 파랑.
(function () {
  window.OmokboardAdapters = window.OmokboardAdapters || {};

  window.OmokboardAdapters.bowling = {
    id: 'bowling',

    restore(game, state) {
      game.applyOnline(state);
    },

    applyMove(game, { x, to, v, spin, state, nextTurn }) {
      game.replay({ x, to, v, spin }, { ...state, turn: nextTurn });
    },

    confirm(game, state) {
      game.confirm(state);
    },

    onLocalMove(game, cb) {
      game.hooks.afterMove = cb;
    },

    setInputEnabled(game, on) {
      game.inputLocked = !on;
      if (!on) game.dropGrab();
      game.draw();
    },
  };
})();

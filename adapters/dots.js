// 점잇기 어댑터: 서버 프로토콜과 DotsGame 사이를 잇는다.
// 방(DO) 좌석 라벨 'black'/'white'는 오목 기준이라 선공이 'black'이다.
// 점잇기는 빨강이 선공이므로 DO의 'black' 좌석 == 빨강, 'white' 좌석 == 파랑으로 매핑한다.
// 점수와 다음 차례는 서버가 다시 계산한다.
(function () {
  window.OmokboardAdapters = window.OmokboardAdapters || {};

  window.OmokboardAdapters.dots = {
    id: 'dots',

    restore(game, state) {
      if (!state) return;
      game.hLines = state.hLines.map((row) => row.slice());
      game.vLines = state.vLines.map((row) => row.slice());
      game.boxes = state.boxes.map((row) => row.slice());
      game.scores = { ...state.scores };
      // state.turn은 multiplayer.js가 서버 turn('black'/'white')으로 덮어써서 넘긴다.
      game.turnColor = state.turn === 'black' ? 'red' : 'blue';
      game.lastLine = null; // 서버 상태에는 마지막 수가 없다
      game.updateUI();
      game.draw();
    },

    restoreResult(game) {
      game.handleGameOver();
    },

    applyMove(game, move) {
      game.placeLine(move.line, { remote: true });
    },

    onLocalMove(game, cb) {
      game.hooks.afterMove = (m) => cb({
        line: m.line,
      });
    },

    setInputEnabled(game, on) {
      game.inputLocked = !on;
    },
  };
})();

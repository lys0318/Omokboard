// 리버시 어댑터: 서버 프로토콜과 ReversiGame 사이를 잇는다.
// 리버시는 이미 내부 색상이 'black'/'white'라 방(DO) 좌석 라벨과 그대로 일치한다.
// 점수와 다음 차례는 서버가 다시 계산한다.
(function () {
  window.OmokboardAdapters = window.OmokboardAdapters || {};

  window.OmokboardAdapters.reversi = {
    id: 'reversi',

    restore(game, state) {
      if (!state) return;
      game.board = state.board.map((row) => row.slice());
      game.currentTurn = state.turn;
      game.lastMove = null; // 서버 상태에는 마지막 수가 없다
      game.updateUI();
      game.draw();
    },

    restoreResult(game) {
      game.handleGameOver();
    },

    applyMove(game, move) {
      game.placeStone(move.row, move.col, { remote: true });
    },

    onLocalMove(game, cb) {
      game.hooks.afterMove = (m) => cb({
        row: m.row,
        col: m.col,
      });
    },

    setInputEnabled(game, on) {
      game.inputLocked = !on;
    },
  };
})();

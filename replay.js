// 결과 창의 "설정 바꾸기"와 모드 선택 창의 "하던 판으로 돌아가기" 버튼을 넣는다. 모드 선택 창이 있는 모든 게임이 함께 쓴다.
// "다시 하기"는 각 게임이 같은 설정으로 바로 시작한다. 점검: scripts/replay-check.mjs
(function () {
  // [window의 게임 이름, 처음 뜨는 모드 창, "게임 재시작" 버튼, "다시 하기" 버튼, 시작하기 전에 고르는 즉시 바뀌는 설정]
  const GAMES = [
    ['omokGame', 'mode-overlay', 'reset-btn', 'modal-reset-btn'],
    ['chessGame', 'chess-mode-overlay', 'chess-restart-btn', 'chess-modal-reset'],
    ['reversiGame', 'rev-mode-overlay', 'rev-restart-btn', 'rev-modal-reset'],
    ['c4Game', 'c4-mode-overlay', 'c4-restart-btn', 'c4-modal-reset'],
    ['dotsGame', 'dots-mode-overlay', 'dots-restart-btn', 'dots-modal-reset'],
    ['tttGame', 'variant-overlay', 'ttt-reset-btn', 'ttt-modal-reset'],
    ['uttGame', 'variant-overlay', 'uttt-reset-btn', 'uttt-modal-reset'],
    ['alkkagiGame', 'ak-mode-overlay', 'ak-reset-btn', 'ak-modal-reset', ['variant']],
    ['ttakjiGame', 'tj-mode-overlay', 'tj-reset-btn', 'tj-modal-reset'],
    ['yutGame', 'yut-mode-overlay', 'yut-reset-btn', 'yut-modal-reset', ['rule']],
    ['baseballGame', 'bb-mode-overlay', 'bb-reset-btn', 'bb-modal-reset', ['digits']],
    ['sudokuGame', 'sudoku-mode-overlay', 'sudoku-reset-btn', 'sudoku-modal-reset', ['mode', 'vsAI']],
    ['mineGame', 'mine-mode-overlay', 'mine-reset-btn', 'mine-modal-reset'],
  ];
  const $ = (id) => document.getElementById(id);
  const en = window.i18n.getLang() === 'en';
  const button = (className, text) => Object.assign(document.createElement('button'), { className, textContent: text });
  // 틱택토 페이지는 한 모드 창에 두 게임의 버튼이 함께 들어간다
  const hideBacks = () => document.querySelectorAll('.back-to-game').forEach((b) => b.classList.add('hidden'));

  for (const [name, overlayId, restartId, replayId, picks = []] of GAMES) {
    const game = window[name];
    if (!game) continue;
    const overlay = $(overlayId), replay = $(replayId);
    const back = button('btn primary back-to-game hidden', en ? '← Back to Current Game' : '← 하던 판으로 돌아가기');
    const settings = button('btn secondary large change-settings', en ? 'Change Settings' : '설정 바꾸기');
    overlay.querySelector('h2').after(back);
    replay.after(settings);

    let saved = [];
    $(restartId).addEventListener('click', () => { // 게임이 먼저 모드 창을 연다
      saved = picks.map((k) => game[k]);
      hideBacks();
      back.classList.remove('hidden');
    });
    back.addEventListener('click', () => {
      picks.forEach((k, i) => { game[k] = saved[i]; });
      overlay.classList.add('hidden');
      game.resumeGame?.(); // 멈춘 시계·화면을 이어 간다
    });
    settings.addEventListener('click', () => {
      hideBacks();
      replay.closest('.overlay').classList.add('hidden');
      game.showModeScreen();
    });
  }
})();

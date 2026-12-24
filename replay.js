// 결과 창의 "설정 바꾸기"와 모드 선택 창의 "하던 판 이어하기" 버튼을 넣는다. 모드 선택 창이 있는 모든 게임이 함께 쓴다.
// "다시 하기"는 각 게임이 같은 설정으로 바로 시작한다. 점검: scripts/replay-check.mjs
// 이어하기: saveState·loadState가 있는 게임은 페이지를 떠날 때 하던 판을 브라우저에 저장해 하루 동안 이어 할 수 있다. 점검: scripts/resume-check.mjs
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
    ['bowlingGame', 'bw-mode-overlay', 'bw-reset-btn', 'bw-modal-reset', ['frames', 'extreme']],
  ];
  const SAVE_VERSION = 1; // saveState가 돌려주는 모양을 바꾸면 올린다(예전 판은 버린다)
  const SAVE_MS = 24 * 3600e3;
  const $ = (id) => document.getElementById(id);
  const en = window.i18n.getLang() === 'en';
  const button = (className, text) => Object.assign(document.createElement('button'), { className, textContent: text });
  // 틱택토 페이지는 한 모드 창에 두 게임의 버튼이 함께 들어간다
  const hideBacks = () => document.querySelectorAll('.back-to-game').forEach((b) => b.classList.add('hidden'));

  for (const [name, overlayId, restartId, replayId, picks = []] of GAMES) {
    const game = window[name];
    if (!game) continue;
    const overlay = $(overlayId), replay = $(replayId);
    const back = button('btn primary back-to-game hidden', en ? 'Resume Your Game' : '하던 판 이어하기');
    const settings = button('btn secondary large change-settings', en ? 'Change Settings' : '설정 바꾸기');
    overlay.querySelector('h2').after(back);
    replay.after(settings);

    let saved = [];
    let resume = null; // 지난번에 저장한 판. 없으면 back은 재시작 전에 하던 판으로 돌아간다
    const key = 'resume-' + name;
    const drop = () => { try { localStorage.removeItem(key); } catch { /* 저장소가 막힌 브라우저 */ } };
    if (game.saveState) {
      try {
        const s = JSON.parse(localStorage.getItem(key));
        if (s?.v === SAVE_VERSION && Date.now() - s.at < SAVE_MS) resume = s.state;
      } catch { /* 저장소가 막혔거나 깨진 저장 */ }
      if (resume) back.classList.remove('hidden');
      else drop();
      const save = () => {
        const state = game.saveState();
        if (state === undefined) return; // 시작하지 않았거나 온라인: 저장해 둔 판을 건드리지 않는다
        if (state === null) return drop(); // 끝난 판
        if (!overlay.classList.contains('hidden')) picks.forEach((k, i) => { state[k] = saved[i]; }); // 재시작 창에서 둘러보던 설정 말고 하던 판의 설정
        try { localStorage.setItem(key, JSON.stringify({ v: SAVE_VERSION, at: Date.now(), state })); } catch { /* 저장소가 막혔거나 꽉 참 */ }
      };
      // 휴대폰은 앱을 바꾸면 pagehide 없이 닫히기도 하고, 사파리는 이동할 때 visibilitychange를 빠뜨리기도 한다
      document.addEventListener('visibilitychange', () => { if (document.hidden) save(); });
      window.addEventListener('pagehide', save);
    }
    $(restartId).addEventListener('click', () => { // 게임이 먼저 모드 창을 연다
      saved = picks.map((k) => game[k]);
      resume = null;
      hideBacks();
      back.classList.remove('hidden');
    });
    back.addEventListener('click', () => {
      if (resume) {
        try { game.loadState(resume); } catch (e) { // 못 불러오는 판은 버리고 새 판을 고르게 한다
          console.error(e);
          drop();
          hideBacks();
          game.showModeScreen();
        }
        resume = null;
        return;
      }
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

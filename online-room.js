// 온라인 대전 화면: 방 만들기·코드 입장·대기 창·나가기·재대결. 온라인이 되는 모든 게임 페이지가 함께 쓴다.
// 통신은 multiplayer.js, 판 반영은 adapters/가 맡는다. 점검: scripts/online-room-check.mjs
(function () {
  const $ = (id) => document.getElementById(id);
  const t = window.i18n.t;
  const ERR = {
    ROOM_FULL: 'roomFull', ALREADY_STARTED: 'alreadyStarted', NOT_HOST: 'notHost', NEED_PLAYERS: 'needPlayers',
    ROOM_NOT_FOUND: 'roomNotFound', WRONG_GAME: 'wrongGame', NOT_YOUR_TURN: 'notYourTurn', CELL_TAKEN: 'cellTaken',
    SEQ_MISMATCH: 'seqMismatch', CREATE_FAILED: 'createFailed', REPLACED: 'replaced',
  };
  let shareBtn = null; // 방 코드 칸은 페이지에 하나뿐이다
  const rooms = {}; // gameId → 입장 함수. 틱택토 페이지만 둘(일반·얼티밋)이다

  // 필수
  //   gameId, game
  //   overlay: 결과 창 id
  //   hide: 온라인에서 감출 버튼 id. "게임 재시작"은 서버에 알리지 않는 로컬 동작이라 나가기·다시하기로 대신한다
  // 게임마다 다를 때만
  //   prefix: 한 페이지에 온라인 게임이 둘일 때 요소 id 앞에 붙는 글자
  //   createBtn: 방 만들기 버튼 id. null이면 게임이 돌려받은 입장 함수를 직접 부른다
  //   prepare(...): 게임을 시작하기 직전에 부른다. 입장 함수가 받은 인자를 그대로 받는다
  //   initialState(): 방장이 고른 설정
  //   onStart(session): 서버에 보낼 게임 전용 요청을 연결한다
  //   onColor(seat): 내 좌석 표시. 기본은 선공(black)이면 me-black, 후공이면 me-white를 켠다
  //   onLobby(seats, host): 2~4인 방. 있으면 인원 표시도 이 함수가 맡는다
  //   errors: 오류 문구를 바꿀 때
  window.setupOnlineRoom = ({
    gameId, game, overlay, hide, prefix = '', createBtn = prefix + 'online-create-btn',
    prepare, initialState, onStart, onLobby, errors,
    onColor = (seat) => {
      for (const s of ['black', 'white', 'green', 'yellow']) $(prefix + 'me-' + s)?.classList.toggle('hidden', seat !== s);
    },
  }) => {
    const panel = $('room-panel');
    const statusEl = $('room-status');
    const winOverlay = $(overlay);
    const rematchBtn = $(prefix + 'online-rematch-btn');
    const endgameStatusEl = $(prefix + 'online-endgame-status');
    const joinErrorEl = $(prefix + 'join-code-error');
    const copyBtn = $('room-copy');
    const copyLabel = copyBtn.innerHTML;
    const errKeys = { ...ERR, ...errors };
    const setCount = (n) => { if (!onLobby) $('room-count').textContent = `${n} / 2`; };
    let shareLink = '';
    let session = null;

    const ui = {
      onLobby,
      onColor,
      onStatus(status) {
        if (status === 'playing') {
          // 정원이 찼다 — 짧게 보여준 뒤 게임 화면으로 넘어간다.
          setCount(2);
          statusEl.textContent = t('online.starting');
          return;
        }
        if (status === 'waiting') {
          setCount(1);
          panel.classList.remove('hidden'); // 상대가 나가서 되돌아온 경우 다시 노출
          winOverlay.classList.add('hidden'); // 지난 판의 종료 모달이 남아있지 않도록
        }
        statusEl.textContent = t('online.' + status);
      },
      onCode(code, url) {
        shareLink = url;
        $('room-code').textContent = code;
        $('room-code-row').classList.remove('hidden');
        setCount(1);
        if (navigator.share && !shareBtn) { // 휴대폰 공유 창: 카카오톡 등으로 바로 초대
          shareBtn = document.createElement('button');
          shareBtn.id = 'room-share';
          shareBtn.className = 'btn primary';
          shareBtn.textContent = t('online.share');
          shareBtn.addEventListener('click', () => {
            navigator.share({ text: t('online.shareText'), url: shareLink }).catch(() => {}); // 공유 창을 닫아도 오류로 온다
          });
          copyBtn.before(shareBtn);
        }
      },
      onError(code) {
        statusEl.textContent = joinErrorEl.textContent = errKeys[code] ? t('online.err.' + errKeys[code]) : code;
      },
      onRematchWait() {
        endgameStatusEl.textContent = t('online.rematchWait');
      },
      onRematchStart() {
        rematchBtn.disabled = false;
        endgameStatusEl.textContent = '';
        winOverlay.classList.add('hidden');
      },
    };

    function wait() {
      panel.classList.remove('hidden');
      statusEl.textContent = t('online.waiting');
    }

    function begin(...args) {
      wait();
      prepare?.(...args);
      game.startGame('online');
      game.inputLocked = true;
      for (const id of hide) $(id).classList.add('hidden');
      $(prefix + 'online-leave-mid-btn').classList.remove('hidden');
      session = window.Multiplayer.start({
        gameId, game, adapter: window.OmokboardAdapters[gameId], ui, initialState: initialState?.(),
      });
      onStart?.(session);
    }

    function leave() {
      session?.leave();
      location.href = '/';
    }

    game.onGameOver = () => {
      $(prefix + 'online-endgame').classList.remove('hidden');
      endgameStatusEl.textContent = '';
      rematchBtn.disabled = false; // 지난 판에서 눌러 비활성화된 채 남아있지 않도록
    };

    if (createBtn) $(createBtn).addEventListener('click', () => begin());
    $(prefix + 'join-code-confirm').addEventListener('click', () => {
      const code = $(prefix + 'join-code-input').value.trim().toUpperCase();
      if (code.length !== 6) joinErrorEl.textContent = t('online.err.codeLength');
      else location.search = `?room=${code}`;
    });
    copyBtn.addEventListener('click', async () => {
      if (!shareLink) return;
      try {
        await navigator.clipboard.writeText(shareLink);
      } catch { // 앱 안에서 열린 브라우저는 복사를 막기도 한다 → 직접 복사할 수 있게 보여 준다
        prompt(t('online.copyManual'), shareLink);
        return;
      }
      copyBtn.textContent = t('online.copied');
      setTimeout(() => { copyBtn.innerHTML = copyLabel; }, 2000);
    });
    $(prefix + 'online-leave-btn').addEventListener('click', leave);
    $(prefix + 'online-leave-mid-btn').addEventListener('click', () => {
      if (confirm(t('online.confirmLeaveMidGame'))) leave();
    });
    rematchBtn.addEventListener('click', () => {
      if (!session) return;
      session.rematch();
      rematchBtn.disabled = true;
      endgameStatusEl.textContent = t('online.rematchWaitingSelf');
    });

    // 링크로 들어온 경우, 서버에 실제 게임 종류를 물어 그 게임으로 입장한다
    // (다른 게임 방 코드를 잘못 입력했을 때 엉뚱하게 들어가지 않도록). 페이지마다 한 번만 묻는다.
    const roomCode = new URLSearchParams(location.search).get('room');
    if (roomCode && !Object.keys(rooms).length) {
      wait();
      fetch(`/api/room/${roomCode}/info`)
        .then((res) => (res.ok ? res.json() : Promise.reject()))
        .then((data) => (rooms[data.gameId] ? rooms[data.gameId]() : ui.onError('WRONG_GAME')))
        .catch(() => ui.onError('ROOM_NOT_FOUND'));
    }
    rooms[gameId] = begin;
    return begin;
  };
})();

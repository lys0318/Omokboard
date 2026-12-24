// 온라인 대전 화면 점검: 게임 페이지의 실제 HTML과 스크립트를 가짜 화면에서 돌려
// 방 만들기·코드 입장·대기 창·나가기·재대결이 게임마다 맞게 연결됐는지 본다.
// 실행: node scripts/online-room-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// [페이지, 방 gameId, window의 게임 이름, id 접두사, 온라인에서 감출 버튼, 결과 창, initialState]
const GAMES = [
  ['omok', 'omok', 'omokGame', '', ['reset-btn', 'local-leave-btn'], 'win-overlay'],
  ['connect4', 'connect4', 'c4Game', '', ['c4-restart-btn', 'c4-local-leave-btn'], 'c4-win-overlay'],
  ['reversi', 'reversi', 'reversiGame', '', ['rev-restart-btn', 'rev-local-leave-btn'], 'rev-win-overlay'],
  ['dots', 'dots', 'dotsGame', '', ['dots-restart-btn', 'dots-local-leave-btn'], 'dots-win-overlay'],
  ['chess', 'chess', 'chessGame', '', ['chess-restart-btn', 'chess-local-leave-btn'], 'chess-win-overlay'],
  ['alkkagi', 'alkkagi', 'alkkagiGame', '', ['ak-reset-btn', 'ak-local-leave-btn'], 'ak-win-overlay', { variant: 'extreme' }],
  ['ttakji', 'ttakji', 'ttakjiGame', '', ['tj-reset-btn', 'tj-local-leave-btn'], 'tj-win-overlay'],
  ['number-baseball', 'number-baseball', 'baseballGame', '', ['bb-reset-btn', 'bb-local-leave-btn'], 'bb-win-overlay', { digits: 4 }],
  ['tictactoe', 'tictactoe', 'tttGame', '', ['ttt-reset-btn', 'ttt-local-leave-btn'], 'ttt-win-overlay'],
  ['tictactoe', 'ultimate', 'uttGame', 'uttt-', ['uttt-reset-btn', 'uttt-local-leave-btn'], 'uttt-win-overlay'],
  ['bowling', 'bowling', 'bowlingGame', '', ['bw-reset-btn', 'bw-local-leave-btn'], 'bw-win-overlay', { frames: 5, extreme: true }],
  ['yut', 'yut', 'yutGame', '', ['yut-reset-btn', 'yut-local-leave-btn'], 'yut-win-overlay', { rule: 'dokkaebi' }],
];
const MODAL_RESET = { 'win-overlay': 'modal-reset-btn' };

class El {
  constructor(cls = '') {
    const set = new Set(cls.split(/\s+/).filter(Boolean));
    this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c),
      toggle: (c, on = !set.has(c)) => (on ? set.add(c) : set.delete(c)) };
    Object.assign(this, { style: {}, textContent: '', innerHTML: '링크 복사', value: '', disabled: false, children: [], on: {} });
  }
  addEventListener(type, f) { (this.on[type] ??= []).push(f); }
  click() { for (const f of this.on.click ?? []) f({ type: 'click' }); }
  append(...c) { this.children.push(...c); }
  before(el) { this.prev = el; }
  replaceChildren(...c) { this.children = c; }
}

function open(file, search, info) {
  const html = read(file);
  const els = {};
  for (const [tag] of html.matchAll(/<[a-z][^>]*\bid="[^"]+"[^>]*>/g)) {
    els[tag.match(/\bid="([^"]+)"/)[1]] = new El(tag.match(/\bclass="([^"]*)"/)?.[1]);
  }
  const calls = { start: [], session: [], confirm: true, copied: null, timers: [], shared: [] };
  const makeGame = () => ({ hooks: {}, variant: 'extreme', rule: 'dokkaebi', frames: 5, extreme: true, modes: [],
    startGame(m) { this.modes.push(m); }, setColor(c) { this.setTo = c; }, showModeScreen() {} });
  const win = { i18n: { t: (k) => k, getLang: () => 'ko' }, OmokboardAdapters: {} };
  for (const [, id, name] of GAMES) { win[name] = makeGame(); win.OmokboardAdapters[id] = { id }; }
  const session = new Proxy({}, { get: (_, k) => (...a) => calls.session.push([k, ...a]) });
  win.Multiplayer = { start: (o) => { calls.start.push(o); return session; } };
  const location = { search, href: '' };
  const color = { fill: '#fff', ko: '색', en: 'C' };
  const ctx = vm.createContext({
    window: win, console, location, URLSearchParams, confirm: () => calls.confirm,
    navigator: { clipboard: { writeText: async (s) => { if (calls.blocked) throw new Error('복사 막힘'); calls.copied = s; } },
      share: async (d) => { calls.shared.push(d); throw new Error('공유 창을 닫음'); } },
    prompt: (_, s) => { calls.prompted = s; }, setTimeout: (f) => calls.timers.push(f),
    document: { getElementById: (id) => els[id] ?? null, createElement: () => new El(), querySelectorAll: () => [] },
    fetch: async (url) => { calls.url = url; return { ok: !!info, json: async () => info }; },
    YUT_COLORS: { p1: color, p2: color, p3: color, p4: color }, YUT_KEY_OF: { black: 'p1', white: 'p2', green: 'p3', yellow: 'p4' },
  });
  Object.defineProperty(ctx, 'setupOnlineRoom', { get: () => win.setupOnlineRoom });
  // multiplayer.js 뒤에 있는 스크립트를 페이지 순서대로: 공통 파일과 인라인 코드만 (게임 엔진·분석 도구는 가짜로 대신)
  const after = html.slice(html.indexOf('/multiplayer.js'));
  for (const [, attrs, body] of after.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) {
    const src = attrs.match(/src="\/?(online-room\.js)/)?.[1];
    if (src) vm.runInContext(read(src), ctx);
    else if (!attrs.includes('src=')) vm.runInContext(body.replace(/^\s*import .*$/gm, ''), ctx);
  }
  return { els, calls, win, location };
}

let failed = 0;
const tick = () => new Promise((r) => setTimeout(r));
for (const dir of ['', 'en/']) for (const [page, gameId, name, prefix, hide, overlay, initialState] of GAMES) {
  const file = `${dir}${page}.html`;
  const eq = (what, got, want) => {
    if (JSON.stringify(got) !== JSON.stringify(want)) { failed++; console.error(`FAIL ${file} ${gameId}: ${what} = ${JSON.stringify(got)} (기대 ${JSON.stringify(want)})`); }
  };
  try {
    // 1) 방 만들기
    const p = open(file, '', null), { els, calls, win } = p, game = win[name];
    const el = (id) => els[prefix + id], hidden = (id) => els[id].classList.contains('hidden');
    if (gameId === 'number-baseball') game.hooks.onlineCreate(4); // 자릿수를 고른 뒤 게임이 부른다
    else if (gameId === 'bowling') game.hooks.onlineCreate(); // 프레임 수를 고른 뒤
    else el('online-create-btn').click();
    eq('start 횟수', calls.start.length, 1);
    const o = calls.start[0], ui = o.ui;
    eq('start 인자', [o.gameId, o.game === game, o.adapter?.id], [gameId, true, gameId]);
    eq('initialState', o.initialState, initialState);
    eq('게임 시작', [game.modes, game.inputLocked], [['online'], true]);
    eq('대기 창', [hidden('room-panel'), els['room-status'].textContent], [false, 'online.waiting']);
    eq('버튼 감춤', [...hide.map(hidden), hidden(prefix + 'online-leave-mid-btn')], [true, true, false]);

    // 2) 코드·색·상태·오류 표시
    const url = 'https://x/?room=ABC123', copy = els['room-copy'];
    copy.innerHTML = ''; ui.onCode('ABC123', url); copy.click(); await tick();
    eq('코드', [els['room-code'].textContent, hidden('room-code-row'), calls.copied], ['ABC123', false, url]);
    eq('복사 표시', copy.textContent, 'online.copied');
    calls.timers.forEach((f) => f()); eq('복사 표시 되돌림', copy.innerHTML, '링크 복사');
    calls.blocked = true; copy.click(); await tick(); eq('복사가 막히면 주소 보여 주기', calls.prompted, url);
    const share = copy.prev; ui.onCode('ABC123', url); eq('공유 버튼은 하나', copy.prev === share, true);
    share.click(); await tick(); eq('공유', calls.shared, [{ text: 'online.shareText', url }]);
    for (const seat of ['black', 'white']) {
      game.myColor = seat; ui.onColor(seat); // 순서는 multiplayer.js와 같다
      if (['ttakji', 'number-baseball'].includes(gameId)) eq('내 색', game.setTo, seat);
      else if (gameId !== 'bowling') eq(`내 색 ${seat}`, [hidden(prefix + 'me-black'), hidden(prefix + 'me-white')], (seat === 'black') === (gameId !== 'chess') ? [false, true] : [true, false]);
    }
    const two = gameId !== 'yut';
    ui.onStatus('playing', {}); eq('시작 표시', [els['room-status'].textContent, two ? els['room-count'].textContent : '2 / 2'], ['online.starting', '2 / 2']);
    els['room-panel'].classList.add('hidden'); els[overlay].classList.remove('hidden');
    ui.onStatus('waiting', {}); eq('대기 복귀', [hidden('room-panel'), hidden(overlay), two ? els['room-count'].textContent : '1 / 2'], [false, true, '1 / 2']);
    for (const s of ['paused', 'finished', 'reconnecting']) { ui.onStatus(s, {}); eq(s, els['room-status'].textContent, 'online.' + s); }
    for (const [code, text] of [['ROOM_FULL', two ? 'online.err.roomFull' : 'online.err.roomFull4'], ['ROOM_NOT_FOUND', 'online.err.roomNotFound'],
      ['WRONG_GAME', 'online.err.wrongGame'], ['NOT_YOUR_TURN', 'online.err.notYourTurn'], ['SEQ_MISMATCH', 'online.err.seqMismatch'],
      ['CREATE_FAILED', 'online.err.createFailed'], ['REPLACED', 'online.err.replaced'], ['XYZ', 'XYZ']]) {
      ui.onError(code); eq(code, [els['room-status'].textContent, el('join-code-error').textContent], [text, text]);
    }

    // 3) 게임별 서버 요청
    calls.session.length = 0;
    if (gameId === 'ttakji') game.hooks.sendHit(1, 2, 3);
    if (gameId === 'number-baseball') { game.hooks.sendSecret('1234'); game.hooks.sendGuess('5678'); }
    if (gameId === 'yut') {
      game.myColor = 'black'; ui.onColor('black'); ui.onLobby(['black'], 'black');
      eq('혼자면 시작 불가', [hidden('room-start-btn'), els['room-start-btn'].disabled, hidden('room-wait-host')], [false, true, true]);
      ui.onLobby(['black', 'white'], 'black'); els['room-start-btn'].click();
      eq('참가자', [els['room-players'].children.length, els['room-start-btn'].disabled, els['room-count'].textContent], [2, false, '2 / 4 · 도깨비 윷']);
      ui.onLobby(['black', 'white'], 'white'); eq('손님', [hidden('room-start-btn'), hidden('room-wait-host')], [true, false]);
      game.hooks.requestThrow(); game.hooks.requestFlick(1, 2); game.hooks.requestDraw();
    }
    eq('서버 요청', calls.session, { ttakji: [['send', 'hit', { x: 1, y: 2, power: 3 }, true]],
      'number-baseball': [['send', 'secret', { secret: '1234' }], ['send', 'guess', { guess: '5678' }, true]],
      yut: [['send', 'start', {}], ['throwDice'], ['send', 'flick', { vx: 1, vy: 2 }, true], ['send', 'draw', {}, true]] }[gameId] ?? []);

    // 4) 결과 창과 재대결
    calls.session.length = 0; el('online-rematch-btn').disabled = true;
    game.onGameOver();
    const reset = MODAL_RESET[overlay] ?? overlay.replace('win-overlay', 'modal-reset');
    eq('결과 버튼', [hidden(prefix + 'online-endgame'), hidden(reset), el('online-rematch-btn').disabled], [false, true, false]);
    el('online-rematch-btn').click();
    eq('재대결 요청', [calls.session, el('online-rematch-btn').disabled, el('online-endgame-status').textContent], [[['rematch']], true, 'online.rematchWaitingSelf']);
    ui.onRematchWait(); eq('상대 재대결', el('online-endgame-status').textContent, 'online.rematchWait');
    els[overlay].classList.remove('hidden'); ui.onRematchStart();
    eq('재대결 시작', [hidden(overlay), el('online-rematch-btn').disabled, el('online-endgame-status').textContent], [true, false, '']);

    // 5) 나가기
    calls.session.length = 0; calls.confirm = false; el('online-leave-mid-btn').click(); eq('나가기 취소', [calls.session, p.location.href], [[], '']);
    calls.confirm = true; el('online-leave-mid-btn').click(); eq('중간 나가기', [calls.session, p.location.href], [[['leave']], '/']);
    p.location.href = ''; el('online-leave-btn').click(); eq('결과 창 나가기', p.location.href, '/');

    // 6) 코드 입력과 초대 링크
    const j = open(file, '', null);
    j.els[prefix + 'join-code-input'].value = 'abc'; j.els[prefix + 'join-code-confirm'].click();
    eq('짧은 코드', [j.els[prefix + 'join-code-error'].textContent, j.location.search], ['online.err.codeLength', '']);
    j.els[prefix + 'join-code-input'].value = ' abc123 '; j.els[prefix + 'join-code-confirm'].click();
    eq('코드 입장', j.location.search, '?room=ABC123');
    for (const [info, started, text] of [[{ gameId }, [gameId], 'online.waiting'], [{ gameId: 'nope' }, [], 'online.err.wrongGame'], [null, [], 'online.err.roomNotFound']]) {
      const l = open(file, '?room=ABC123', info);
      eq('링크 대기', [l.els['room-panel'].classList.contains('hidden'), l.els['room-status'].textContent, l.calls.url], [false, 'online.waiting', '/api/room/ABC123/info']);
      await tick();
      eq('링크 입장', [l.calls.start.map((s) => s.gameId), l.els['room-status'].textContent], [started, text]);
    }
  } catch (e) { failed++; console.error(`FAIL ${file} ${gameId}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); }
}
if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log(`OK: 온라인 화면 ${GAMES.length}개 게임 × 한국어·영어`);

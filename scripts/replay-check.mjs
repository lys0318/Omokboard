// 다시 하기·설정 바꾸기·하던 판 이어하기 점검: 실제 페이지 HTML과 실제 게임 코드의 버튼 연결을 가짜 화면에서 눌러 본다.
// 실행: node scripts/replay-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as alkkagiCore from '../alkkagi-core.mjs';
import * as ttakjiCore from '../ttakji-core.mjs';
import * as Bowl from '../bowling-core.mjs';
import * as yutRules from '../yut-rules.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');

// [페이지, 게임 파일, window의 게임 이름, 모드 창, 재시작 버튼, 다시 하기 버튼, 하던 판 상태, 다시 하기가 넘길 인자, 모드 창에서 미리 눌러 볼 버튼]
const ai = { gameMode: 'ai', difficulty: 'hard' }, args = ['ai', 'hard'];
const GAMES = [
  ['omok', 'script.js', 'omokGame', 'mode-overlay', 'reset-btn', 'modal-reset-btn', ai, args],
  ['chess', 'chess.js', 'chessGame', 'chess-mode-overlay', 'chess-restart-btn', 'chess-modal-reset', ai, args, ['chess-ai-select-btn']],
  ['reversi', 'reversi.js', 'reversiGame', 'rev-mode-overlay', 'rev-restart-btn', 'rev-modal-reset', ai, args, ['rev-ai-select-btn']],
  ['connect4', 'connect4.js', 'c4Game', 'c4-mode-overlay', 'c4-restart-btn', 'c4-modal-reset', ai, args, ['c4-ai-select-btn']],
  ['dots', 'dots.js', 'dotsGame', 'dots-mode-overlay', 'dots-restart-btn', 'dots-modal-reset', ai, args, ['dots-ai-select-btn']],
  ['tictactoe', 'tictactoe.js', 'tttGame', 'variant-overlay', 'ttt-reset-btn', 'ttt-modal-reset', ai, args],
  ['tictactoe', 'ultimate.js', 'uttGame', 'variant-overlay', 'uttt-reset-btn', 'uttt-modal-reset', ai, args],
  ['alkkagi', 'alkkagi.js', 'alkkagiGame', 'ak-mode-overlay', 'ak-reset-btn', 'ak-modal-reset', { ...ai, variant: 'classic' }, args, ['ak-extreme-btn']],
  ['ttakji', 'ttakji.js', 'ttakjiGame', 'tj-mode-overlay', 'tj-reset-btn', 'tj-modal-reset', { mode: 'ai', difficulty: 'hard', phase: 'aim', counts: { black: 3, white: 4 } }, ['ai'], ['tj-ai-btn']],
  ['yut', 'yut.js', 'yutGame', 'yut-mode-overlay', 'yut-reset-btn', 'yut-modal-reset', { gameMode: 'pvp', difficulty: 'normal', playerCount: 3, rule: 'basic' }, ['pvp', 'normal', 3], ['yut-rule-dokkaebi']],
  ['number-baseball', 'number-baseball.js', 'baseballGame', 'bb-mode-overlay', 'bb-reset-btn', 'bb-modal-reset', { mode: 'ai', difficulty: 'hard', digits: 3, phase: 'playing', mySecret: '123', history: [1] }, ['ai'], ['bb-ai-btn', 'bb-d4-btn']],
  ['sudoku', 'sudoku.js', 'sudokuGame', 'sudoku-mode-overlay', 'sudoku-reset-btn', 'sudoku-modal-reset', { mode: 'solo', vsAI: false, difficulty: 'hard' }, ['hard'], ['sudoku-ai-btn']],
  ['minesweeper', 'minesweeper.js', 'mineGame', 'mine-mode-overlay', 'mine-reset-btn', 'mine-modal-reset', { difficulty: 'hard' }, ['hard']],
  ['bowling', 'bowling.js', 'bowlingGame', 'bw-mode-overlay', 'bw-reset-btn', 'bw-modal-reset', { mode: 'ai', difficulty: 'hard', extreme: true, frames: 5 }, ['ai'], ['bw-ai-btn', 'bw-classic-btn', 'bw-len-10']],
];

class El {
  constructor(id = '', cls = '', overlay = null) {
    const set = new Set(cls.split(/\s+/).filter(Boolean));
    this.classList = { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c),
      toggle: (c, on = !set.has(c)) => (on ? set.add(c) : set.delete(c)) };
    Object.defineProperty(this, 'className', { set: (v) => v.split(/\s+/).forEach((c) => set.add(c)), get: () => [...set].join(' ') });
    Object.assign(this, { id, overlay, style: {}, textContent: '', on: {}, next: [] });
  }
  addEventListener(type, f) { (this.on[type] ??= []).push(f); }
  click() { for (const f of this.on.click ?? []) f({ type: 'click', target: this }); }
  after(...c) { this.next.unshift(...c); }
  closest() { return this.overlay; }
  querySelector(sel) { return (this.sub ??= {})[sel] ??= new El(); }
}

function open(file, code, name, state) {
  const html = read(file), els = {};
  for (const m of html.matchAll(/<[a-z][^>]*\bid="([^"]+)"[^>]*>/g)) {
    const cls = m[0].match(/\bclass="([^"]*)"/)?.[1] ?? '';
    const over = [...html.slice(0, m.index).matchAll(/<div id="([^"]+)" class="overlay[ "]/g)].at(-1)?.[1];
    els[m[1]] = new El(m[1], cls, els[over] ?? null);
  }
  const made = [], starts = [];
  const document = { getElementById: (id) => els[id] ?? null, addEventListener() {}, querySelector: () => null,
    querySelectorAll: (sel) => made.filter((e) => e.classList.contains(sel.slice(1))),
    createElement: () => { const e = new El(); made.push(e); return e; } };
  const window = { i18n: { t: (k) => k, getLang: () => (file.startsWith('en/') ? 'en' : 'ko') }, addEventListener() {}, location: {} };
  const ctx = vm.createContext({ ...alkkagiCore, ...ttakjiCore, ...yutRules, Bowl, console, document, window, Date, setInterval: () => 1, clearInterval() {},
    setTimeout() {}, clearTimeout() {}, requestAnimationFrame: () => 1, cancelAnimationFrame() {} });
  vm.runInContext(read(code).replace(/^import .*$/gm, '').replace(/^export /gm, '').replace(/^window\.\w+ = new (\w+)\(\);/m, 'globalThis.Game = $1;'), ctx);
  const hub = html.match(/<script>(\s*window\.tttHub = [\s\S]*?)<\/script>/)?.[1];
  if (hub) vm.runInContext(hub, ctx);

  // 화면을 그리는 일은 빼고 버튼 연결만 본다
  const g = Object.create(ctx.Game.prototype);
  const overlay = (re) => Object.values(els).find((e) => re.test(e.id) && (code !== 'tictactoe.js' || !e.id.startsWith('uttt')) && (code !== 'ultimate.js' || e.id.startsWith('uttt')));
  const closesWin = String(ctx.Game.prototype.startGame).includes('win-overlay'); // 결과 창을 startGame이 직접 닫는 게임
  for (const k of ['canvas', 'boardEl', 'boardElement', 'throwBtn', 'flagBtn', 'padEl', 'statusEl', 'timerDisplayElement']) g[k] = new El();
  g.$ = (id) => els[id] ?? null;
  Object.assign(g, { modeOverlay: overlay(/(^|[a-z0-9]-)mode-overlay$/), winOverlay: overlay(/(^|-)win-overlay$/),
    resetBtn: els['reset-btn'], modalResetBtn: els['modal-reset-btn'], hooks: {}, timers: [], idleWaiters: [], ...state,
    startGame: (...a) => { starts.push(a); if (closesWin) g.winOverlay.classList.add('hidden'); }, draw() {}, render() {}, updateStatus() {}, updateGlow() {}, updateUI() {}, updateTimerDisplay() {} });
  if (!('gameMode' in state) && !('mode' in state)) delete g.gameMode;
  g.bindEvents();
  window[name] = g;
  if (name === 'uttGame') window.tttGame = undefined;
  vm.runInContext(read('replay.js'), ctx);
  return { els, g, starts, made };
}

let failed = 0;
const en = { settings: 'Change Settings', back: 'Resume Your Game' }, ko = { settings: '설정 바꾸기', back: '하던 판 이어하기' };
for (const dir of ['', 'en/']) for (const [page, code, name, modeId, restartId, replayId, state, want, picks = []] of GAMES) {
  const file = `${dir}${page}.html`;
  const eq = (what, got, exp) => {
    if (JSON.stringify(got) !== JSON.stringify(exp)) { failed++; console.error(`FAIL ${file} ${code}: ${what} = ${JSON.stringify(got)} (기대 ${JSON.stringify(exp)})`); }
  };
  try {
    const { els, g, starts, made } = open(file, code, name, state);
    const html = read(file), text = dir ? en : ko;
    eq('replay.js가 게임 코드 뒤에 있음', html.indexOf('/replay.js?v=') > html.indexOf(code), true);
    const replay = els[replayId], win = replay.overlay, mode = els[modeId];
    const settings = made.find((e) => e.textContent === text.settings), back = made.find((e) => e.textContent === text.back);
    eq('버튼 자리', [replay.next[0] === settings, mode.querySelector('h2').next[0] === back], [true, true]);
    const hidden = (e) => e.classList.contains('hidden');
    const keys = Object.keys(state), snap = () => JSON.stringify(keys.map((k) => g[k])), before = snap();

    // 1) 다시 하기: 묻지 않고 같은 설정으로
    mode.classList.add('hidden'); win.classList.remove('hidden');
    replay.click();
    eq('다시 하기', [starts, hidden(win), hidden(mode)], [[want], true, true]);

    // 2) 게임 재시작 → 이것저것 눌러 봄 → 하던 판으로
    starts.length = 0;
    els[restartId].click();
    eq('재시작을 누른 화면', [hidden(mode), hidden(back)], [false, false]);
    for (const id of picks) els[id].click();
    back.click();
    eq('돌아간 화면', [hidden(mode), starts, snap()], [true, [], before]);
    if (page === 'tictactoe') eq('보이는 판', [hidden(els['ttt-classic']), hidden(els['ttt-ultimate'])], code === 'ultimate.js' ? [true, false] : [false, true]);

    // 온라인 메뉴나 입장 창에서 돌아온 뒤에도 다음 설정 화면은 첫 단계만 보여야 한다.
    const onlineId = g.modeOverlay.id.replace(/mode-overlay$/, 'step-online');
    const online = [els[onlineId], els[onlineId + '-join']].filter(Boolean);
    for (const step of online) {
      els[restartId].click();
      if (page === 'tictactoe') g.showModeScreen();
      step.classList.remove('hidden');
      back.click();
      els[restartId].click();
      if (page === 'tictactoe') g.showModeScreen();
      eq('설정 재진입 ' + step.id, hidden(step), true);
      back.click();
    }

    // 3) 결과 창의 설정 바꾸기: 끝난 판으로는 돌아가지 않는다
    els[restartId].click(); back.click(); win.classList.remove('hidden');
    settings.click();
    eq('설정 바꾸기', [hidden(win), hidden(g.modeOverlay ?? mode), hidden(back), starts], [true, false, true, []]);
  } catch (e) { failed++; console.error(`FAIL ${file} ${code}: ${e.stack.split('\n').slice(0, 3).join(' | ')}`); }
}
if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log(`OK: 다시 하기 ${GAMES.length}개 게임 × 한국어·영어`);

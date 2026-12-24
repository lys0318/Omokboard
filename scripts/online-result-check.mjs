// 결과 창 제목 점검: 온라인에서는 내 색 기준으로 승리/패배가 나오는지, AI 대전·같은 기기 대전은 그대로인지.
// 실행: node scripts/online-result-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as alkkagiCore from '../alkkagi-core.mjs';
import * as yutRules from '../yut-rules.mjs';
import * as Bowl from '../bowling-core.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const fx = vm.createContext({ console });
vm.runInContext(read('fx.js') + '\nglobalThis.FX = FX;', fx);

// lang.js의 실제 문구(앞 세 개가 한국어, 뒤 세 개가 영어)
const titles = [...read('lang.js').matchAll(/'(game\.(?:win|lose|draw))': '([^']*)'/g)].map((m) => [m[1], m[2]]);
const TEXT = { ko: Object.fromEntries(titles.slice(0, 3)), en: Object.fromEntries(titles.slice(3, 6)) };

// first = 선공(방 좌석 black)이 이긴 판을 만들고 종료 함수를 부른다
const GAMES = {
  'script.js': (g, first) => { g.currentTurn = first ? 'black' : 'white'; g.handleWin([]); },
  'connect4.js': (g, first) => { g.turnColor = first ? 'red' : 'yellow'; g.handleWin(); },
  'reversi.js': (g, first) => { g.getCounts = () => ({ black: first ? 40 : 24, white: first ? 24 : 40 }); g.handleGameOver(); },
  'dots.js': (g, first) => { g.scores = { red: first ? 15 : 10, blue: first ? 10 : 15 }; g.handleGameOver(); },
  'tictactoe.js': (g, first) => g.handleWin(first ? 'X' : 'O', 0, { remote: true }),
  'ultimate.js': (g, first) => g.handleWin(first ? 'X' : 'O', { remote: true }),
  'alkkagi.js': (g, first) => { g.marbles = [{ color: first ? 'red' : 'blue', alive: true }]; g.checkWin(); },
  'yut.js': (g, first) => { g.order = ['p1', 'p2']; g.players = { p1: { done: first ? 4 : 0 }, p2: { done: first ? 0 : 4 } }; g.checkWin(); },
  'bowling.js': (g, first) => { // 빨강(0)이 방장이자 AI 대전의 사람
    Object.assign(g, { mode: g.gameMode, frames: 5, ball: {}, timers: [], $: (id) => (id === 'bw-win-title' ? g.winTitle : g.winDesc), loop() {}, score: (who) => (who === 0) === first ? 150 : 100 });
    g.finish();
  },
};

const el = () => ({ textContent: '', style: {}, classList: { add() {}, remove() {}, toggle() {} } });
function titleOf(file, lang, mode, myColor, first) {
  const ctx = vm.createContext({
    ...alkkagiCore, ...yutRules, Bowl, console, clearInterval() {}, setTimeout: (f) => f(), document: { querySelector: () => null },
    window: { i18n: { t: (k) => TEXT[lang][k] ?? k, getLang: () => lang } },
  });
  vm.runInContext(read(file).replace(/^import .*$/gm, '').replace(/^export /gm, '')
    .replace(/^window\.\w+ = new (\w+)\(\);/m, 'globalThis.Game = $1;'), ctx);
  const g = Object.create(ctx.Game.prototype);
  for (const k of ['winTitle', 'winDesc', 'winOverlay', 'timerDisplayElement']) g[k] = el();
  for (const k of ['updateUI', 'updateStatus', 'draw', 'render', 'drawWinLine']) g[k] = () => {};
  Object.assign(g, { gameMode: mode, myColor, human: 'X', hooks: {} });
  GAMES[file](g, first);
  return g.winTitle.textContent;
}

let failed = 0;
for (const file of Object.keys(GAMES)) for (const lang of ['ko', 'en']) for (const first of [true, false]) {
  for (const [mode, myColor, win] of [
    ['online', 'black', first], ['online', 'white', !first], // 이긴 사람 화면만 승리
    ['ai', undefined, first],                                // AI 대전은 사람이 선공
    ['pvp', undefined, true],                                // 같은 기기: 누가 이겨도 승리 화면
  ]) {
    const title = titleOf(file, lang, mode, myColor, first);
    if (!title || fx.FX.isWin(title) !== win) {
      failed++;
      console.error(`FAIL ${file} ${lang} ${mode} 나=${myColor ?? '-'} 승자=${first ? '선공' : '후공'} → "${title}"`);
    }
  }
}
if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log('OK');

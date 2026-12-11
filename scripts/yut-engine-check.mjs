// 윷놀이 엔진 검사: 실제 yut.js를 DOM 없이 불러와 2~4인 규칙을 확인한다.
// 차례 순서, 모든 상대 잡기, 승리 판정, 빠진 사람 건너뛰기.
// 실행: node scripts/yut-engine-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const pending = []; // 가짜 setTimeout: flush()로 직접 돌린다
const ctx = vm.createContext({ Math, console, window: {}, setTimeout: (fn) => pending.push(fn) });
const src = readFileSync(new URL('../yut.js', import.meta.url), 'utf8').replace(/window\.yutGame\s*=\s*new YutGame\(\);?/, '');
vm.runInContext(`${src}\nglobalThis.__C = YutGame;`, ctx);
const flush = () => { while (pending.length) pending.shift()(); };

const W = -1, FIN = 99;
let failed = 0;
const check = (ok, msg) => { if (!ok) { failed++; console.error('FAIL', msg); } };

// 화면을 건드리는 메서드는 막고, 규칙 메서드만 쓰는 게임 객체
function game(order = ['p1', 'p2']) {
  const g = Object.create(ctx.__C.prototype);
  g.players = {};
  for (const k of ['p1', 'p2', 'p3', 'p4']) g.players[k] = { tokens: [W, W, W, W], done: 0 };
  Object.assign(g, {
    order: [...order], current: order[0], results: [], canThrow: true, phase: 'throw',
    selectedToken: null, destOptions: [], isGameOver: false, busy: false, gameMode: 'pvp', vsAI: false,
    difficulty: 'normal', inputLocked: false, hooks: {},
    throwResultEl: { textContent: '' }, statusEl: { textContent: '', style: {} },
    winTitle: { textContent: '' }, winDesc: { textContent: '' }, winOverlay: { classList: { remove() {}, add() {} } },
  });
  for (const m of ['draw', 'updateStatus', 'updateThrowBtn', 'updateGlow', 'renderResults', 'stopGlow', 'startGlow']) g[m] = () => {};
  return g;
}

// 차례 순서: 빠진 자리를 건너뛰고 돈다
{
  const g = game(['p1', 'p2', 'p4']);
  check(g.nextPlayer('p2') === 'p4', `nextPlayer(p2) = ${g.nextPlayer('p2')}`);
  check(g.nextPlayer('p4') === 'p1', `nextPlayer(p4) = ${g.nextPlayer('p4')}`);
  check(g.nextPlayer('p3') === 'p4', `빠진 p3 다음 = ${g.nextPlayer('p3')}`);
}

// 모든 상대 잡기: 도착 칸의 다른 사람 말을 모두 잡고, 판에 없는 사람(p4)은 건드리지 않는다
{
  const g = game(['p1', 'p2', 'p3']);
  g.players.p1.tokens = [6, W, W, W];
  g.players.p2.tokens = [7, 7, W, W];
  g.players.p3.tokens = [7, W, W, W];
  g.players.p4.tokens = [7, W, W, W];
  const r = g.executeMove('p1', 0, 1);
  check(r.dest === 7 && r.captured, `잡기 결과 ${JSON.stringify(r)}`);
  check(g.players.p2.tokens.every((t) => t === W), `p2 말이 남음 ${g.players.p2.tokens}`);
  check(g.players.p3.tokens[0] === W, `p3 말이 남음 ${g.players.p3.tokens}`);
  check(g.players.p4.tokens[0] === 7, `판에 없는 p4 말을 건드림 ${g.players.p4.tokens}`);
}

// 승리: 셋째 사람도 4개 완주하면 끝난다
{
  const g = game(['p1', 'p2', 'p3']);
  g.players.p3.tokens = [FIN, FIN, FIN, FIN];
  g.players.p3.done = 4;
  check(g.checkWin() === true && g.isGameOver, 'p3 완주가 승리로 안 잡힘');
  flush();
  check(/초록/.test(g.winTitle.textContent), `승리 제목 ${g.winTitle.textContent}`);
}

// 빠진 사람 건너뛰기: 차례인 사람이 빠지면 다음 사람 차례, 던져 둔 결과는 버린다
{
  const g = game(['p1', 'p2', 'p3']);
  g.current = 'p2';
  g.results = [{ v: 3, name: '걸' }];
  g.canThrow = false;
  g.phase = 'selectToken';
  g.removePlayer('p2', 'p3');
  check(g.current === 'p3', `current = ${g.current}`);
  check(g.results.length === 0 && g.canThrow && g.phase === 'throw', '차례가 넘어갔는데 결과가 남음');
  check(!g.order.includes('p2'), `order = ${g.order}`);
  check(/파랑/.test(g.throwResultEl.textContent), `안내 문구 ${g.throwResultEl.textContent}`);
  // 차례가 아닌 사람이 빠지면 지금 차례는 그대로
  g.results = [{ v: 1, name: '도' }];
  g.removePlayer('p1', 'p3');
  check(g.current === 'p3' && g.results.length === 1, '차례가 아닌 사람이 빠졌는데 결과가 지워짐');
}

// 온라인 시작 상태: 자리 목록과 첫 차례를 따른다(자리가 없으면 2명)
{
  const g = game();
  g.setupOnline({ seats: ['black', 'green', 'yellow'], turn: 'green' });
  check(JSON.stringify(g.order) === '["p1","p3","p4"]' && g.current === 'p3', `setupOnline ${g.order} ${g.current}`);
  check(g.currentTurn === 'green', `currentTurn ${g.currentTurn}`);
  g.setupOnline({ rule: 'basic', turn: 'black' });
  check(JSON.stringify(g.order) === '["p1","p2"]', `자리 없는 로비 상태 ${g.order}`);
}

if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log('OK: 윷놀이 엔진 2~4인 규칙');

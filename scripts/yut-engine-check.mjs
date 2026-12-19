import { play } from '../worker/yut.mjs';
import * as rules from '../yut-rules.mjs';
// 윷놀이 엔진 검사: 실제 yut.js를 DOM 없이 불러와 2~4인 규칙을 확인한다.
// 차례 순서, 모든 상대 잡기, 승리 판정, 빠진 사람 건너뛰기.
// 실행: node scripts/yut-engine-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const pending = []; // 가짜 setTimeout: flush()로 직접 돌린다
const ctx = vm.createContext({ ...rules, Math, console, window: {}, setTimeout: (fn) => pending.push(fn) });
const src = readFileSync(new URL('../yut.js', import.meta.url), 'utf8').replace(/^import .*;$/m, '').replace('export const YUT_COLORS','const YUT_COLORS').replace(/window\.yutGame\s*=\s*new YutGame\(\);?/, '');
vm.runInContext(`${src}\nglobalThis.__C = YutGame;`, ctx);
const flush = () => { while (pending.length) pending.shift()(); };

const W = -1, FIN = 99;
let failed = 0;
const check = (ok, msg) => { if (!ok) { failed++; console.error('FAIL', msg); } };

// 화면을 건드리는 메서드는 막고, 규칙 메서드만 쓰는 게임 객체
function game(order = ['p1', 'p2']) {
  const g = Object.create(ctx.__C.prototype);
  g.players = {};
  for (const k of ['p1', 'p2', 'p3', 'p4']) g.players[k] = { tokens: [W, W, W, W], done: 0, shieldNode: null };
  Object.assign(g, {
    W: 500, rule: 'basic', nodes: [], traps: [], trapHit: null, order: [...order], current: order[0], results: [], canThrow: true, phase: 'throw',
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

// ─── 2부: 도깨비 칸과 카드 ───
const put = (g, k, ...pos) => { g.players[k].tokens = [...pos, W, W, W, W].slice(0, 4); };

// 도깨비 칸 도착: 멈추면 true, 지나가기·카드 이동·기본 윷이면 false
{
  const g = game(['p1', 'p2']);
  Object.assign(g, { rule: 'dokkaebi', nodes: [9] });
  put(g, 'p1', 7);
  check(g.executeMove('p1', 0, 2).dokkaebi === true, '도깨비 칸에 멈췄는데 false');
  put(g, 'p1', 7);
  check(g.executeMove('p1', 0, 3).dokkaebi === false, '지나가기만 했는데 true');
  put(g, 'p1', 7);
  check(g.executeMove('p1', 0, 2, true).dokkaebi === false, '카드 이동인데 true');
  g.rule = 'basic'; put(g, 'p1', 7);
  check(g.executeMove('p1', 0, 2).dokkaebi === false, '기본 윷인데 true');
}

// 빽도로 출발 칸에서 대기로 돌아가도 대기 중인 남의 말을 잡은 걸로 치지 않는다
{
  const g = game(['p1', 'p2']);
  put(g, 'p1', 0);
  const r = g.executeMove('p1', 0, -1);
  check(r.dest === W && !r.captured, `대기로 물러나며 잡기 판정 ${JSON.stringify(r)}`);
}

// 보호막 칸 공존 잡기: 보호막인 p2는 남고 p3만 잡힌다
{
  const g = game(['p1', 'p2', 'p3']);
  put(g, 'p1', 7); put(g, 'p2', 9, 9); put(g, 'p3', 9);
  g.players.p2.shieldNode = 9;
  const r = g.executeMove('p1', 0, 2);
  check(r.captured && g.players.p3.tokens[0] === W, 'p3가 안 잡힘');
  check(g.players.p2.tokens[0] === 9 && g.players.p2.tokens[1] === 9, '보호막인 p2가 잡힘');
}

// 보호막은 묶음을 따라가고, 완주하면 사라지고, 주인 차례가 다시 오면 사라진다
{
  const g = game(['p1', 'p2']);
  put(g, 'p2', 9, 9); g.players.p2.shieldNode = 9;
  g.executeMove('p2', 0, 1);
  check(g.players.p2.shieldNode === 10, `보호막이 안 따라감 ${g.players.p2.shieldNode}`);
  put(g, 'p2', 18); g.players.p2.shieldNode = 18;
  g.executeMove('p2', 0, 3);
  check(g.players.p2.shieldNode === null, '완주했는데 보호막이 남음');
  g.players.p2.shieldNode = 4; g.current = 'p1';
  g.endTurn();
  check(g.current === 'p2' && g.players.p2.shieldNode === null, '주인 차례가 왔는데 보호막이 남음');
}

// 카드 7종
{
  const g = game(['p1', 'p2', 'p3', 'p4']);
  const fresh = () => { for (const k of g.order) { put(g, k); g.players[k].shieldNode = null; g.players[k].done = 0; } g.canThrow = false; };

  fresh(); g.applyCard('again', 'p1', 7);
  check(g.canThrow === true, 'again: 한 번 더가 안 생김');

  fresh(); put(g, 'p1', 7, 7); put(g, 'p2', 9);
  let r = g.applyCard('fwd2', 'p1', 7);
  check(g.players.p1.tokens[0] === 9 && g.players.p1.tokens[1] === 9 && r.captured && g.canThrow, `fwd2: ${g.players.p1.tokens} ${JSON.stringify(r)}`);
  check(g.players.p2.tokens[0] === W, 'fwd2: 못 잡음');

  fresh(); put(g, 'p1', 19);
  r = g.applyCard('fwd2', 'p1', 19);
  check(r.finished && g.players.p1.done === 1, `fwd2 완주: ${JSON.stringify(r)} done=${g.players.p1.done}`);

  fresh(); put(g, 'p1', 7); put(g, 'p2', 6);
  r = g.applyCard('back1', 'p1', 7);
  check(g.players.p1.tokens[0] === 6 && r.captured && g.canThrow, `back1: ${g.players.p1.tokens} ${JSON.stringify(r)}`);

  fresh(); put(g, 'p1', 7); put(g, 'p2', 12); put(g, 'p3', 3); g.players.p3.shieldNode = 3;
  check(JSON.stringify(g.swapTargets('p1', 7)) === '[12]', `swap 대상 ${g.swapTargets('p1', 7)}`);
  g.applyCard('swap', 'p1', 7, null);
  check(g.players.p1.tokens[0] === 7 && g.players.p2.tokens[0] === 12, 'swap null인데 바뀜');
  g.applyCard('swap', 'p1', 7, 3);
  check(g.players.p1.tokens[0] === 7 && g.players.p3.tokens[0] === 3, '보호막 칸과 바뀜');
  r = g.applyCard('swap', 'p1', 7, 12);
  check(g.players.p1.tokens[0] === 12 && g.players.p2.tokens[0] === 7 && !r.captured, `swap: ${g.players.p1.tokens} / ${g.players.p2.tokens}`);

  fresh(); put(g, 'p1', 7); g.applyCard('shield', 'p1', 7);
  check(g.players.p1.shieldNode === 7, 'shield: 보호막이 안 생김');

  fresh(); put(g, 'p1', 7); put(g, 'p2', 18); g.players.p2.shieldNode = 18; put(g, 'p3', 16); put(g, 'p4', 15);
  const t = g.leaderTarget('p1');
  check(t && t.key === 'p3' && t.node === 16, `leader 대상 ${JSON.stringify(t)}`);
  r = g.applyCard('leader', 'p1', 7);
  check(g.players.p3.tokens[0] === 15 && g.players.p4.tokens[0] === 15 && !r.captured, `leader: p3 ${g.players.p3.tokens} p4 ${g.players.p4.tokens}`);
  check(g.players.p2.tokens[0] === 18, 'leader: 보호막 말이 물러남');

  fresh(); put(g, 'p1', 7); put(g, 'p2', 12);
  const before = JSON.stringify(g.players);
  r = g.applyCard('dud', 'p1', 7);
  check(JSON.stringify(g.players) === before && !r.captured && !g.canThrow, 'dud: 무언가 바뀜');
}

// 한 칸에 여러 사람 말: 사람마다 자리를 비켜 그린다
{
  const g = game(['p1', 'p2', 'p3']);
  put(g, 'p1', 9); put(g, 'p2', 9);
  const a = g.stackOffset(9, 'p1'), b = g.stackOffset(9, 'p2');
  check(a.dx < 0 && b.dx > 0 && a.dy === 0 && b.dy === 0, `2명 비키기 ${JSON.stringify([a, b])}`);
  put(g, 'p3', 9);
  const c = ['p1', 'p2', 'p3'].map((k) => JSON.stringify(g.stackOffset(9, k)));
  check(new Set(c).size === 3, `3명 비키기 ${c}`);
  put(g, 'p2'); put(g, 'p3');
  check(JSON.stringify(g.stackOffset(9, 'p1')) === '{"dx":0,"dy":0}', '혼자인데 비킴');
}

// ─── 2부: 멍석 던지기 흐름 · 주머니 · AI ───
// 낙, 쌓인 결과 없음 → 턴 넘김 / 쌓인 결과 있음 → 말 고르기 / 낙이면 한 번 더가 없다
{
  const g = game(['p1', 'p2', 'p3']);
  g.canThrow = true; // 윷·모로 생긴 한 번 더
  g.applyThrowResult(null);
  check(g.canThrow === false, '낙인데 한 번 더가 남음');
  check(/낙/.test(g.throwResultEl.textContent), `낙 안내 ${g.throwResultEl.textContent}`);
  flush();
  check(g.current === 'p2', `낙·결과 없음인데 턴이 안 넘어감: ${g.current}`);

  g.results = [{ v: 4, name: '윷' }]; g.canThrow = true;
  g.applyThrowResult(null);
  check(g.phase === 'selectToken' && g.current === 'p2', `낙·결과 있음: phase ${g.phase}, current ${g.current}`);
  pending.length = 0;
}

// 온라인에서 남이 던진 결과로 움직일 말이 없으면 차례는 던진 사람이 보낸 상태로만 넘어간다
// (받는 쪽이 따로 넘기면, 상태가 먼저 도착했을 때 한 칸 더 넘어간다)
{
  const g = game(['p1', 'p2', 'p3']);
  Object.assign(g, { gameMode: 'online', current: 'p1' });
  g.applyThrowResult(null, { emit: false });
  g.current = 'p2'; // 던진 사람(p1)의 상태가 먼저 도착해 서버 차례(p2)가 반영됨
  flush();
  check(g.current === 'p2', `받는 쪽이 차례를 한 번 더 넘김: ${g.current}`);
  g.applyThrowResult(null, { emit: true });
  flush();
  check(g.current === 'p3', `던진 사람은 차례를 넘겨야 함: ${g.current}`);
}

// 주머니 대기 중 복원 → 다시 요청(두 번 불러도 한 번만)
{
  const g = game(['p1', 'p2']);
  let n = 0;
  Object.assign(g, { gameMode: 'online', pouch: 9, current: 'p1', inputLocked: false, drawPending: false, hooks: { requestDraw: () => n++ } });
  g.resumePouch(); g.resumePouch();
  check(n === 1, `requestDraw ${n}번`);
  g.pouch = null; g.drawPending = false; g.resumePouch();
  check(n === 1, '주머니가 없는데 요청함');
}

// 카드가 온 뒤 효과를 내기 전(0.9초)에는 다시 요청하지 않는다 — 어댑터가 메시지마다 resumePouch를 부른다
{
  const g = game(['p1', 'p2']);
  let n = 0;
  Object.assign(g, { gameMode: 'online', pouch: 9, current: 'p1', inputLocked: false, drawPending: false, hooks: { requestDraw: () => n++ } });
  g.resumePouch();
  g.applyServerCard('dud', true);
  g.resumePouch(); g.resumePouch();
  check(n === 1, `카드를 받은 뒤 또 요청함: requestDraw ${n}번`);
  flush();
  check(g.pouch === null, `카드 효과 뒤에도 주머니가 열려 있음 ${g.pouch}`);
  g.resumePouch();
  check(n === 1, `주머니를 닫은 뒤 요청함: requestDraw ${n}번`);
}

// AI 자리 바꾸기: 손해 보는 바꾸기는 고르지 않는다
{
  const g = game(['p1', 'p2']);
  put(g, 'p2', 17); put(g, 'p1', 3);           // p2가 앞서 있다 → 바꾸면 손해
  check(g.aiSwapChoice('p2', 17) === null, `손해인데 바꿈 ${g.aiSwapChoice('p2', 17)}`);
  put(g, 'p2', 3); put(g, 'p1', 17, 12);       // 앞선 상대와 바꾸면 이득, 가장 이득인 칸
  check(g.aiSwapChoice('p2', 3) === 17, `이득인 바꾸기 ${g.aiSwapChoice('p2', 3)}`);
}

// AI가 두는 중에 새 판을 시작하면, 지난 판이 예약해 둔 일은 새 판을 건드리지 않는다
{
  const g = game(['p1', 'p2']);
  Object.assign(g, { gameMode: 'ai', current: 'p2', playerCount: 2 });
  g.aiTurn();
  g.reset();
  flush();
  check(g.current === 'p1' && g.results.length === 0 && g.canThrow && !g.busy, `재시작 뒤 AI가 이어 둠: ${g.current} ${JSON.stringify(g.results)} busy ${g.busy}`);
  check(g.players.p2.tokens.every(t => t === W), `재시작 뒤 AI 말이 움직임: ${g.players.p2.tokens}`);
}
// 멍석 재생이 재시작으로 끊기면(play가 null로 끝남) AI 결과를 넣지 않는다
{
  ctx.YutFlick = await import('../yut-dokkaebi.mjs');
  const g = game(['p1', 'p2']);
  let cut;
  Object.assign(g, { rule: 'dokkaebi', gameMode: 'ai', current: 'p1', mat: { open() {}, close() {}, play: () => ({ then: (f) => { cut = f; } }) } });
  let went = 0;
  g.aiFlick(() => went++);
  cut(null);
  flush();
  check(g.results.length === 0 && went === 0, `끊긴 멍석의 결과가 들어감: ${JSON.stringify(g.results)} next ${went}`);
}
// 판 중에 나간 사람 다음 차례가 된 사람의 보호막도 끝난다(endTurn과 같다)
{
  const g = game(['p1', 'p2', 'p3']);
  g.players.p2.tokens[0] = 7; g.players.p2.shieldNode = 7;
  g.removePlayer('p1', 'p2');
  check(g.current === 'p2' && g.players.p2.shieldNode === null, `보호막이 남음: ${g.players.p2.shieldNode}`);
}

// ─── 함정 ───
const dkGame = (order, traps, tokens) => {
  const g = game(order); g.rule = 'dokkaebi'; g.traps = traps;
  for (const k in tokens) g.players[k].tokens = tokens[k];
  return g;
};
{ // 약한 함정: 두 칸 뒤로, 사라진다. 업힌 말은 같이
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }], { p1: [6, 6, W, W] });
  const r = g.executeMove('p1', 0, 2);
  check(g.players.p1.tokens.join() === '6,6,-1,-1' && g.traps.length === 0 && !r.captured && !r.dokkaebi, `약한 함정: ${g.players.p1.tokens} 남은 함정 ${g.traps.length}`);
  check(g.trapHit?.key === 'p1' && g.trapHit.strong === false, '약한 함정 알림 없음');
}
{ // 강한 함정: 대기로. 감투로도 못 막고 감투는 사라진다
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: true }], { p1: [6, 6, 3, W] });
  g.players.p1.shieldNode = 6;
  g.executeMove('p1', 0, 2);
  check(g.players.p1.tokens.join() === '-1,-1,3,-1' && g.traps.length === 0 && g.players.p1.shieldNode === null, `강한 함정: ${g.players.p1.tokens} 감투 ${g.players.p1.shieldNode}`);
}
{ // 지나가기만 하면 안 걸린다
  const g = dkGame(['p1', 'p2'], [{ node: 7, strong: true }], { p1: [6, W, W, W] });
  g.executeMove('p1', 0, 2);
  check(g.players.p1.tokens[0] === 8 && g.traps.length === 1 && g.trapHit === null, `지나갔는데 걸림: ${g.players.p1.tokens}`);
}
{ // 물러난 칸의 상대를 잡는다. 물러난 칸이 도깨비 칸이어도 주머니는 안 연다
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }], { p1: [7, W, W, W], p2: [6, W, W, W] });
  g.nodes = [6];
  const r = g.executeMove('p1', 0, 1);
  check(r.captured && g.players.p2.tokens[0] === W && g.players.p1.tokens[0] === 6 && !r.dokkaebi, `물러나며 잡기: ${JSON.stringify(r)}`);
}
{ // 또 함정이면 연달아
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }, { node: 6, strong: true }], { p1: [7, W, W, W] });
  g.executeMove('p1', 0, 1);
  check(g.players.p1.tokens[0] === W && g.traps.length === 0, `연달아 함정: ${g.players.p1.tokens} ${g.traps.length}`);
}
{ // 첫 칸의 약한 함정은 대기로
  const g = dkGame(['p1', 'p2'], [{ node: 1, strong: false }], {});
  g.executeMove('p1', 0, 1);
  check(g.players.p1.tokens[0] === W, `1번 칸 약한 함정: ${g.players.p1.tokens}`);
}
{ // 카드로 움직여 멈춰도 걸린다(발걸음). 물러나며 잡으면 한 번 더
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }], { p1: [6, W, W, W] });
  g.canThrow = false;
  g.applyCard('fwd2', 'p1', 6);
  check(g.players.p1.tokens[0] === 6 && g.traps.length === 0 && g.canThrow === false, `발걸음 함정: ${g.players.p1.tokens}`);
}
{ // 도깨비 장난으로 밀린 상대도 걸린다. 그 상대가 나를 잡아도 나는 한 번 더 던지지 않는다
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }], { p1: [6, 2, W, W], p2: [9, W, W, W] });
  g.canThrow = false;
  g.applyCard('leader', 'p1', 2);
  check(g.players.p2.tokens[0] === 6 && g.players.p1.tokens[0] === W && g.canThrow === false, `장난 함정: p2 ${g.players.p2.tokens} p1 ${g.players.p1.tokens}`);
}
{ // 설치할 수 있는 칸: 출발점·도깨비 칸·말·다른 함정은 뺀다. 참가하지 않는 사람은 보지 않는다
  const g = dkGame(['p1', 'p2'], [{ node: 9, strong: true }], { p1: [7, W, W, FIN], p2: [0, W, W, W], p3: [11, W, W, W] });
  g.nodes = [2, 3];
  const spots = g.trapSpots();
  check([0, 2, 3, 7, 9].every(n => !spots.includes(n)) && spots.length === 20 && spots.includes(11) && spots.includes(22), `설치 칸: ${spots}`);
  g.applyCard('trapStrong', 'p1', 7, 12);
  g.applyCard('trap', 'p1', 7, 13);
  g.applyCard('trap', 'p1', 7, 3);   // 도깨비 칸: 무시
  g.applyCard('trap', 'p1', 7, null); // 쓰지 않음
  check(JSON.stringify(g.traps) === '[{"node":9,"strong":true},{"node":12,"strong":true},{"node":13,"strong":false}]', `설치: ${JSON.stringify(g.traps)}`);
}
{ // 새 판에서는 비운다
  const g = dkGame(['p1', 'p2'], [{ node: 9, strong: true }], {});
  ctx.YutFlick = await import('../yut-dokkaebi.mjs');
  g.reset();
  check(g.traps.length === 0, '새 판에 함정이 남음');
  g.traps = [{ node: 9, strong: true }]; g.setupOnline({ rule: 'dokkaebi', nodes: [1] });
  check(g.traps.length === 0, '온라인 새 판에 함정이 남음');
}

// ─── 함정 놓기(칸 고르기)·AI·온라인 전달 ───
{ // 사람: 칸을 고르면 설치되고 하던 차례가 이어진다
  const g = dkGame(['p1', 'p2'], [], { p1: [7, W, W, W] });
  g.canThrow = true; g.results = [];
  g.pouch = 7; g.resolveCard('trap');
  check(g.phase === 'selectSpot' && g.pickCard === 'trap' && g.spotOptions.join() === g.trapSpots().join() && !g.busy, `함정 칸 고르기: ${g.phase} ${g.pickCard}`);
  g.finishCard(g.pickCard, 12);
  check(JSON.stringify(g.traps) === '[{"node":12,"strong":false}]' && g.phase === 'throw' && g.current === 'p1' && g.pouch === null && g.pickCard === null, `설치 뒤: ${JSON.stringify(g.traps)} ${g.phase}`);
  g.pouch = 7; g.resolveCard('trapStrong'); g.finishCard(g.pickCard, null);
  check(g.traps.length === 1, '쓰지 않았는데 설치됨');
}
{ // AI 보통: 상대가 곧 멈출 칸에 놓고, 자기 말은 함정 칸을 피한다
  const g = dkGame(['p1', 'p2'], [], { p1: [11, FIN, FIN, FIN], p2: [1, FIN, FIN, FIN] });
  Object.assign(g, { gameMode: 'ai', current: 'p2' });
  const pick = g.aiTrapChoice('p2', g.trapSpots());
  check([12, 13, 14].includes(pick), `AI 함정 칸: ${pick}`);
  g.traps = [{ node: 4, strong: true }];
  g.results = [{ v: 3, name: '걸' }, { v: 2, name: '개' }];
  for (const d of ['normal', 'hard']) { g.difficulty = d; check(g.aiChoose('p2').res.v === 2, `AI ${d}가 강한 함정으로 감`); }
  g.pouch = 1; g.resolveCard('trap');
  check(g.traps.length === 2 && g.phase !== 'selectSpot', 'AI가 함정을 놓지 않음');
}
{ // 온라인: 함정과 걸린 알림이 상태로 간다. 보낸 뒤 알림은 지운다
  ctx.window.OmokboardAdapters = {};
  vm.runInContext(readFileSync(new URL('../adapters/yut.js', import.meta.url), 'utf8').replace(/^import .*;$/m, ''), ctx);
  const A = ctx.window.OmokboardAdapters.yut;
  const g = dkGame(['p1', 'p2'], [{ node: 8, strong: false }, { node: 14, strong: true }], { p1: [7, W, W, W] });
  g.gameMode = 'online';
  let action; A.onLocalMove(g, m => { action = m; });
  g.results = [{ v: 1, name: '도' }]; g.canThrow = false;
  const before = structuredClone({ rule: g.rule, players: g.players, results: g.results, nodes: g.nodes, traps: g.traps, canThrow: g.canThrow });
  g.applyChosen(0, { v: 1 });
  check(action.tokenIndex === 0 && action.value === 1 && !action.state, '보낼 말과 값만 필요');
  const sent = play(before, 'black', action, null, null, { black: {}, white: {} }).move;
  check(JSON.stringify(sent.state.traps) === '[{"node":14,"strong":true}]' && sent.state.trapHit?.key === 'p1' && g.trapHit === null, `보낸 상태: ${JSON.stringify(sent.state.traps)} ${JSON.stringify(sent.state.trapHit)}`);
  const h = dkGame(['p1', 'p2'], [], {});
  h.gameMode = 'online';
  const shown = []; h.showTrapBanner = (t) => shown.push(t.key);
  A.restore(h, { ...sent.state, turn: 'white', seats: ['black', 'white'] });
  check(JSON.stringify(h.traps) === '[{"node":14,"strong":true}]' && shown.join() === 'p1', `받은 상태: ${JSON.stringify(h.traps)} 알림 ${shown}`);
  A.restore(h, { ...sent.state, traps: undefined, trapHit: undefined, turn: 'white', seats: ['black', 'white'] });
  check(h.traps.length === 0 && shown.length === 1, '함정 없는 상태를 받으면 비워야 함');
}

// ─── 말판 보기·점수판 ───
{ // 튕기기 전에는 말판과 멍석을 몇 번이든 오갈 수 있고, 튕긴 뒤에는 버튼이 숨는다
  const g = dkGame(['p1', 'p2'], [], {});
  g.gameMode = 'online';
  delete g.updateThrowBtn;
  let hidden = true, shots = 0;
  g.peekBtn = { classList: { toggle: (_c, on) => { hidden = on; } } };
  g.throwBtn = { style: {}, querySelector: () => null };
  g.hooks = { requestFlick: () => shots++ };
  g.mat = { open(o) { g.view = 'mat'; Object.assign(this, o); }, close() { g.view = 'board'; this.interactive = false; } };
  g.view = 'board'; g.pouch = null;
  for (let i = 0; i < 3; i++) {
    g.openMat();
    check(g.view === 'mat' && !hidden && g.throwBtn.disabled, `${i}번째 멍석: 보기 버튼 ${!hidden}`);
    g.closeMat();
    check(g.view === 'board' && hidden && !g.throwBtn.disabled && g.canThrow, `${i}번째 말판: 던지기 버튼 막힘 ${g.throwBtn.disabled}`);
  }
  g.openMat();
  g.mat.interactive = false; g.mat.onShot(0, -20); // yut-mat.js는 튕기면 interactive를 먼저 끈다
  check(shots === 1 && hidden, '튕긴 뒤에도 보기 버튼이 보임');
  g.closeMat();
  check(g.view === 'mat', '튕긴 뒤에는 멍석이 닫히면 안 됨');
}
{ // 이긴 순간 점수판도 4/4
  const g = game(['p1', 'p2']);
  delete g.updateStatus;
  g.gameMode = 'ai'; g.current = 'p2';
  g.infoEls = { p1: {}, p2: { textContent: 'AI 3/4' } };
  g.players.p2.done = 4;
  g.checkWin();
  check(g.infoEls.p2.textContent === 'AI 4/4', `이긴 뒤 점수판: ${g.infoEls.p2.textContent}`);
}

{ // 윷으로 말이 나가고 빽도만 남았는데 나머지 말이 모두 대기 중이면: 서버도 차례를 넘긴다(브라우저 쪽은 resume-check)
  const before = { rule: 'basic', canThrow: false, results: [{ v: 4, name: '윷' }, { v: -1, name: '빽도' }],
    players: Object.fromEntries(['p1', 'p2', 'p3', 'p4'].map((k) => [k, { tokens: [k === 'p1' ? 17 : W, W, W, W], done: 0, shieldNode: null }])) };
  const { move } = play(before, 'black', { tokenIndex: 0, value: 4 }, null, null, { black: {}, white: {} });
  check(move.nextTurn === 'white' && move.state.canThrow && !move.state.results.length, `빽도만 남은 뒤 서버 차례: ${move.nextTurn} ${JSON.stringify(move.state.results)}`);
}

{ // 글자는 아직 안 쓴 결과만 보여 준다: 도가 남았는데 이미 쓴 '걸 (3)'이 떠 있으면 걸로 한 칸 간 것처럼 보인다
  const g = game(['p1', 'p2']), text = () => g.throwResultEl.textContent;
  delete g.renderResults;
  g.players.p2.tokens = [5, W, W, W];
  g.applyThrowResult({ v: 5, name: '모' }); g.applyThrowResult({ v: 1, name: '도' });
  check(/모/.test(text()) && /도/.test(text()), `모·도를 던진 뒤 글자: ${text()}`);
  g.applyChosen(0, { v: 5 }); // 모로 5번 칸의 상대 말을 잡아 한 번 더
  check(!/모/.test(text()) && /도/.test(text()), `모를 쓴 뒤 글자: ${text()}`);
  g.applyThrowResult({ v: 3, name: '걸' }); g.applyChosen(0, { v: 3 });
  check(!/걸/.test(text()) && /도/.test(text()), `걸을 쓰고 도가 남았을 때 글자: ${text()}`);
}
{ // 출발점(0번)에 선 말에 빽도: 대기 자리로 돌아간다. 목적지 표시도 오류 없이 나와야 한다
  const g = game(['p1', 'p2']);
  Object.assign(g, { margin: 50, coords: { 0: [5, 5] } });
  g.players.p1.tokens = [0, W, W, W]; g.results = [{ v: -1, name: '빽도' }];
  let o; try { [o] = g.computeDestOptions(0); } catch (err) { o = err; }
  check(o?.dest === W && Number.isFinite(o.x) && Number.isFinite(o.y), `출발점 말 빽도 목적지: ${o?.message ?? JSON.stringify(o)}`);
}

{ // 온라인 상대 차례에는 고리도 '말 선택' 안내도 없다: 상대 말을 내가 고르는 것처럼 보인다
  const g = game(['p1', 'p2']);
  delete g.updateStatus; delete g.updateGlow;
  let glow = null; g.startGlow = () => { glow = true; }; g.stopGlow = () => { glow = false; };
  Object.assign(g, { gameMode: 'online', phase: 'selectToken', canThrow: false, results: [{ v: 3, name: '걸' }] });
  for (const [myColor, mine] of [['black', true], ['white', false]]) {
    g.myColor = myColor; g.updateGlow(); g.updateStatus();
    check(glow === mine && /선택/.test(g.statusEl.textContent) === mine, `빨강 차례, 나=${myColor}: 고리 ${glow}, 글자 ${g.statusEl.textContent}`);
  }
}

// ─── 온라인 통신: 실제 multiplayer.js와 어댑터를, 답이 늦게 오는 가짜 소켓으로 서버 규칙(play)에 잇는다 ───
function onlineRoom(rolls) {
  const el = () => ({ classList: { add() {}, remove() {}, toggle() {} }, textContent: '', disabled: false });
  let ws;
  class WebSocket { static OPEN = 1; readyState = 1; sent = []; on = {}; constructor() { ws = this; } addEventListener(t, fn) { this.on[t] = fn; } send(m) { this.sent.push(JSON.parse(m)); } close() {} }
  const win = { i18n: { t: (k) => k }, sessionStorage: { getItem: () => 'token', setItem() {}, removeItem() {} } };
  const net = vm.createContext({ console, WebSocket, URLSearchParams, window: win, document: { getElementById: el }, setTimeout() {}, clearTimeout() {}, setInterval() {}, clearInterval() {},
    location: { search: '?room=ABC123', protocol: 'https:', host: 'x', origin: 'https://x', pathname: '/yut' } });
  vm.runInContext(readFileSync(new URL('../multiplayer.js', import.meta.url), 'utf8'), net);
  const g = game(['p1', 'p2']); g.gameMode = 'online'; g.inputLocked = true;
  const ui = new Proxy({}, { get: () => () => {} });
  const session = win.Multiplayer.start({ gameId: 'yut', game: g, adapter: ctx.window.OmokboardAdapters.yut, ui });
  g.hooks.requestThrow = () => session.throwDice();
  const srv = { seq: 0, turn: 'black', pending: null, state: { rule: 'basic', seats: ['black', 'white'] } }, rejects = [];
  const receive = (m) => ws.on.message({ data: JSON.stringify(m) });
  const serve = (m) => { // room.js의 onThrow·onMove와 같은 순서로 검사한다
    const no = (reason) => { rejects.push(reason); return { type: 'rejected', reason, state: srv.state, seq: srv.seq, turn: srv.turn }; };
    if (m.seq !== srv.seq + 1) return no('SEQ_MISMATCH');
    if (m.type === 'throw') {
      if (srv.pending || srv.state.canThrow === false) return no('BAD_PHASE');
      return srv.pending = { type: 'throw', sticks: rolls.shift(), seq: ++srv.seq, turn: srv.turn };
    }
    const out = play(structuredClone(srv.state), srv.turn, m.move, srv.pending, null, { black: {}, white: {} });
    if (out.error) return no(out.error);
    Object.assign(srv, { seq: srv.seq + 1, turn: out.move.nextTurn, state: out.move.state, pending: null });
    return { type: 'move', move: out.move, seq: srv.seq, turn: srv.turn, result: out.result };
  };
  ws.on.open(); ws.sent.length = 0;
  receive({ type: 'joined', color: 'black', status: 'playing', seq: 0, turn: 'black', state: srv.state });
  const step = () => receive(serve(ws.sent.shift())); // 서버가 하나 처리하고 답이 도착
  const settle = () => { while (ws.sent.length) step(); };
  const same = () => JSON.stringify([g.players, g.results, g.canThrow, g.currentTurn]) === JSON.stringify([srv.state.players, srv.state.results, srv.state.canThrow, srv.turn]);
  return { g, srv, ws, rejects, step, settle, same };
}
const GEOL = [false, true, true, true], YUT4 = [true, true, true, true];
{ // 답이 오기 전에 던지기를 또 눌러도 한 번만 던져지고, 나온 결과가 화면에서 사라지지 않는다
  const r = onlineRoom([GEOL, GEOL]);
  r.g.onThrow(); r.g.onThrow(); r.settle();
  check(!r.rejects.length && r.same() && r.g.results[0]?.name === '걸', `두 번 누름: 거절 [${r.rejects}], 내 화면 ${JSON.stringify(r.g.results)}, 서버 ${JSON.stringify(r.srv.state.results)}`);
}
{ // 윷 뒤에 바로 또 던질 때: 앞선 행동의 답이 늦게 와도 잠금이 풀리거나 번호가 되돌아가지 않는다
  const r = onlineRoom([YUT4, GEOL, GEOL]);
  r.g.onThrow(); r.step(); r.g.onThrow(); r.step(); r.g.onThrow(); r.settle();
  check(!r.rejects.length && r.same() && r.g.results.map((x) => x.name).join() === '윷,걸', `윷 뒤 연속 던지기: 거절 [${r.rejects}], 내 화면 ${JSON.stringify(r.g.results)}`);
}
{ // 내 화면이 서버와 어긋나면 내 행동의 답이 왔을 때 서버 판으로 맞춘다
  const r = onlineRoom([GEOL]);
  r.g.onThrow(); r.step(); r.g.results = []; r.g.canThrow = true; r.settle();
  check(r.same() && r.g.results.length === 1, `어긋난 판 맞추기: 내 화면 ${JSON.stringify(r.g.results)}`);
}

if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log('OK: 윷놀이 엔진 2~4인 규칙');

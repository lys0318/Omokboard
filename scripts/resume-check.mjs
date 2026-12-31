// 이어하기 점검: 실제 게임 코드로 판을 두다가 페이지를 닫고, 새로 연 페이지에서 "하던 판 이어하기"를 눌러 같은 판인지 본다.
// 실행: node scripts/resume-check.mjs
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import * as alkkagiCore from '../alkkagi-core.mjs';
import * as yutRules from '../yut-rules.mjs';
import * as YutFlick from '../yut-dokkaebi.mjs';

const read = (f) => readFileSync(new URL('../' + f, import.meta.url), 'utf8');
const PAGES = {
  omok: { files: ['script.js', 'adapters/omok.js'], name: 'omokGame', overlay: 'mode-overlay', restart: 'reset-btn' },
  alkkagi: { files: ['alkkagi.js', 'adapters/alkkagi.js'], name: 'alkkagiGame', overlay: 'ak-mode-overlay', restart: 'ak-reset-btn' },
  yut: { files: ['yut.js', 'adapters/yut.js'], name: 'yutGame', overlay: 'yut-mode-overlay', restart: 'yut-reset-btn' },
};
const HOUR = 3600e3;

// ─── 가짜 화면: 오목판의 칸과 돌까지 찾을 수 있을 만큼만 ───
const anything = new Proxy(function () {}, { get: (t, k) => (k === Symbol.toPrimitive ? () => 0 : anything), apply: () => anything, set: () => true });
class El {
  constructor(id = '', cls = '') {
    let set = new Set(cls.split(/\s+/).filter(Boolean));
    this.classList = { add: (...c) => c.forEach((x) => set.add(x)), remove: (...c) => c.forEach((x) => set.delete(x)), contains: (c) => set.has(c),
      toggle: (c, on = !set.has(c)) => (on ? set.add(c) : set.delete(c)) };
    Object.defineProperty(this, 'className', { set: (v) => { set = new Set(v.split(/\s+/)); }, get: () => [...set].join(' ') });
    Object.defineProperty(this, 'innerHTML', { set: () => { this.children = []; } });
    Object.assign(this, { id, style: {}, dataset: {}, textContent: '', on: {}, children: [], parentElement: null });
  }
  appendChild(e) { e.parentElement = this; this.children.push(e); return e; }
  after(e) { (this.parentElement ?? this).appendChild(e); }
  remove() { this.parentElement.children = this.parentElement.children.filter((e) => e !== this); }
  addEventListener(type, f) { (this.on[type] ??= []).push(f); }
  click() { for (const f of this.on.click ?? []) f({ type: 'click', target: this }); }
  closest() { return this.parentElement; }
  getBoundingClientRect() { return { left: 0, top: 0, width: 300, height: 300 }; }
  getContext() { return anything; }
  is(sel) { return [...sel.matchAll(/\.([\w-]+)/g)].every((m) => this.classList.contains(m[1])) && [...sel.matchAll(/\[data-(\w+)="(\w+)"\]/g)].every((m) => String(this.dataset[m[1]]) === m[2]); }
  querySelectorAll(sel) {
    const [first, rest] = sel.split(' '); // "칸 돌"처럼 두 단계까지
    if (rest) return this.querySelectorAll(first).flatMap((e) => e.querySelectorAll(rest));
    return this.children.flatMap((e) => [...(e.is(sel) ? [e] : []), ...e.querySelectorAll(sel)]);
  }
  querySelector(sel) { // h2·.player-name처럼 페이지에 늘 있는 요소는 만들어 준다
    return /^\.(cell|stone|win-line)/.test(sel) ? this.querySelectorAll(sel)[0] ?? null : (this.fixed ??= {})[sel] ??= this.appendChild(new El());
  }
}

// ─── 페이지 열기. disk는 브라우저 저장소, clock은 페이지를 닫아도 흐르는 시계 ───
const clock = { now: 1e12 };
function open(page, disk, { lang = 'ko', mat } = {}) {
  const { files, name, overlay, restart } = PAGES[page];
  const root = new El(), els = {}, win = {}, doc = {};
  for (const m of read(`${page}.html`).matchAll(/<[a-z][^>]*\bid="([^"]+)"[^>]*>/g)) els[m[1]] = root.appendChild(new El(m[1], m[0].match(/\bclass="([^"]*)"/)?.[1]));
  let timers = [], seq = 0;
  const later = (fn, ms = 0, every) => { timers.push({ id: ++seq, at: clock.now + ms, fn, every }); return seq; };
  const cancel = (id) => { timers = timers.filter((t) => t.id !== id); };
  const listen = (on) => (type, f) => (on[type] ??= []).push(f);
  const document = { hidden: false, getElementById: (id) => els[id] ?? null, createElement: () => new El(), addEventListener: listen(doc),
    querySelector: (s) => root.querySelector(s), querySelectorAll: (s) => root.querySelectorAll(s) };
  const window = { innerWidth: 390, i18n: { t: (k) => k, getLang: () => lang }, addEventListener: listen(win), location: {} };
  const context = { ...alkkagiCore, ...yutRules, YutFlick, document, window, getComputedStyle: () => ({}), console: { ...console, error() {} }, Date: { now: () => clock.now }, localStorage: disk,
    setTimeout: later, clearTimeout: cancel, setInterval: (fn, ms) => later(fn, ms, ms), clearInterval: cancel, requestAnimationFrame: (fn) => later(fn, 16), cancelAnimationFrame: cancel };
  if (mat) context.YutMat = mat;
  const ctx = vm.createContext(context);
  for (const f of [...files, 'replay.js']) vm.runInContext(`{${read(f).replace(/^import .*$/gm, '').replace(/^export /gm, '')}\n}`, ctx);
  const g = window[name];
  return {
    g, els, overlay: els[overlay], restart: els[restart], back: root.querySelectorAll('.back-to-game')[0],
    run(ms) { // 시계를 돌려 예약된 일을 시간순으로 한다
      const end = clock.now + ms;
      for (;;) {
        const t = timers.filter((x) => x.at <= end).sort((a, b) => a.at - b.at || a.id - b.id)[0];
        if (!t) break;
        clock.now = Math.max(clock.now, t.at);
        if (t.every) t.at += t.every; else cancel(t.id);
        t.fn();
      }
      clock.now = end;
    },
    close() { document.hidden = true; for (const f of doc.visibilitychange ?? []) f(); for (const f of win.pagehide ?? []) f(); timers = []; },
  };
}
const newDisk = (data = {}) => ({ data, getItem: (k) => data[k] ?? null, setItem: (k, v) => { data[k] = String(v); }, removeItem: (k) => { delete data[k]; } });

let failed = 0;
const plain = (v) => JSON.stringify(v);
const eq = (what, got, want) => { if (plain(got) !== plain(want)) { failed++; console.error(`FAIL ${what}\n  결과 ${plain(got)}\n  기대 ${plain(want)}`); } };
const offered = (p) => !p.back.classList.contains('hidden');
const scenario = (what, f) => { try { f(); } catch (e) { failed++; console.error(`FAIL ${what}: ${e.stack.split('\n').slice(0, 4).join(' | ')}`); } };
// 닫고 → 나중에 다시 열어 → 이어하기를 누른다. 다시 연 판이 닫을 때의 판과 같은지도 본다
function reopen(what, page, p, disk, { away = HOUR, ...opts } = {}) {
  const before = plain(p.g.saveState());
  p.close();
  clock.now += away;
  const q = open(page, disk, opts);
  eq(`${what}: 버튼`, [offered(q), q.back.textContent], [true, opts.lang === 'en' ? 'Resume Your Game' : '하던 판 이어하기']);
  q.back.click();
  eq(`${what}: 모드 창 닫힘`, q.overlay.classList.contains('hidden'), true);
  eq(`${what}: 같은 판`, plain(q.g.saveState()), before);
  return q;
}

// ─── 오목 ───
scenario('오목 1:1', () => {
  const disk = newDisk(), p = open('omok', disk);
  eq('오목: 저장된 판이 없으면 버튼도 없음', offered(p), false);
  p.g.startGame('pvp');
  p.g.placeStone(7, 7); p.g.placeStone(7, 8); p.g.placeStone(8, 8);
  p.run(13_000);
  const q = reopen('오목 1:1', 'omok', p, disk);
  eq('오목: 나가 있던 시간은 빼고 남은 17초부터', [q.g.timeLeft, q.g.timerDisplayElement.textContent], [17, 17]);
  q.run(1000);
  eq('오목: 시계가 다시 감', q.g.timeLeft, 16);
  const last = q.g.boardElement.querySelectorAll('.stone.last');
  eq('오목: 마지막 수 표시', last.map((s) => [s.parentElement.dataset.row, s.parentElement.dataset.col]), [[8, 8]]);
  eq('오목: 화면의 돌 수', q.g.boardElement.querySelectorAll('.stone').length, 3);
});
scenario('오목 AI 응답을 기다리다가 새 판 시작', () => {
  const p = open('omok', newDisk());
  for (const mode of ['pvp', 'ai', 'online']) {
    p.g.startGame('ai', 'easy');
    p.g.placeStone(7, 7);
    p.restart.click();
    p.g.startGame(mode);
    p.run(1500);
    eq('오목 새 판에 이전 AI가 개입하면 안 됨 ' + mode, [p.g.board.flat().filter(Boolean).length, p.g.currentTurn], [0, 'black']);
  }
});
scenario('알까기 AI 발사 예약 후 새 판 시작', () => {
  const p = open('alkkagi', newDisk());
  p.g.startGame('ai', 'easy');
  p.g.turnColor = 'blue';
  p.g.scheduleAIShot();
  let shots = 0;
  p.g.executeAIShot = () => { shots++; };
  p.g.startGame('pvp');
  p.run(1100);
  eq('알까기 이전 판의 AI 예약 취소', shots, 0);
});
scenario('오목 AI 차례', () => {
  const disk = newDisk(), p = open('omok', disk);
  p.g.startGame('ai', 'easy');
  p.g.placeStone(7, 7);
  const q = reopen('오목 AI 차례', 'omok', p, disk, { lang: 'en' });
  eq('오목: AI 차례에는 시계가 없음', q.g.timerDisplayElement.textContent, '-');
  q.run(1200);
  eq('오목: AI가 이어서 둠', [q.g.board.flat().filter(Boolean).length, q.g.currentTurn, q.g.timeLeft], [2, 'black', 30]);
});
scenario('오목 1초 남기고 두기', () => {
  const p = open('omok', newDisk());
  p.g.startGame('ai', 'easy');
  p.run(29_500);
  p.g.placeStone(7, 7); // 남은 0.5초가 AI 생각 시간(1.2초)보다 짧다
  p.run(1300);
  eq('오목: AI가 생각하는 동안 내 시계가 차례를 넘기지 않음', [p.g.board.flat().filter((c) => c === 'white').length, p.g.currentTurn], [1, 'black']);
});

// ─── 알까기 ───
const shoot = (g, i, vx, vy) => { Object.assign(g.marbles[i], { vx, vy }); g.isSimulating = true; g.runPhysics({ marbleIndex: i, vx, vy }); };
scenario('알까기 구르는 중', () => {
  const start = (disk) => { const p = open('alkkagi', disk); p.els['ak-extreme-btn'].click(); p.g.startGame('pvp'); shoot(p.g, 0, 19, 3); p.run(200); return p; };
  const straight = start(newDisk()); straight.run(20_000);
  const disk = newDisk(), p = start(disk);
  eq('알까기: 아직 구르는 중', p.g.isSimulating, true);
  const q = reopen('알까기 구르는 중', 'alkkagi', p, disk);
  q.run(20_000);
  eq('알까기: 끊지 않고 둔 판과 결과가 같음', q.g.saveState(), straight.g.saveState());
  eq('알까기: 방식과 장애물', [q.g.variant, q.g.obstacles.length, q.g.turnColor], ['extreme', 3, 'blue']);
});
scenario('알까기 AI 차례', () => {
  const disk = newDisk(), p = open('alkkagi', disk);
  p.g.startGame('ai', 'hard');
  shoot(p.g, 0, 1, 0);
  while (p.g.isSimulating) p.run(16);
  eq('알까기: AI가 생각 중', [p.g.turnColor, p.g.isAIThinking], ['blue', true]);
  const q = reopen('알까기 AI 차례', 'alkkagi', p, disk);
  q.run(20_000);
  eq('알까기: AI가 쏘고 내 차례', [q.g.turnColor, q.g.isSimulating], ['red', false]);
});

// ─── 윷놀이 ───
const roll = (v) => ({ '-1': { v: -1, name: '빽도' }, 2: { v: 2, name: '개' }, 4: { v: 4, name: '윷' } })[v];
scenario('윷 던진 뒤', () => {
  const disk = newDisk(), p = open('yut', disk);
  p.g.startGame('pvp', null, 3);
  p.g.players.p1.tokens = [3, 3, -1, -1]; p.g.players.p3.shieldNode = 7; p.g.players.p3.tokens[0] = 7;
  p.g.applyThrowResult(roll(2));
  const q = reopen('윷 던진 뒤', 'yut', p, disk);
  eq('윷: 다시 던질 수 없고 말을 고를 차례', [q.g.canThrow, q.g.phase, q.g.order.length, q.g.throwBtn.disabled], [false, 'selectToken', 3, true]);
  q.g.applyChosen(0, { v: 2 });
  eq('윷: 업은 말이 함께 가고 다음 차례', [q.g.players.p1.tokens, q.g.current], [[5, 5, -1, -1], 'p2']);
});
scenario('윷 둘 수 없는 결과', () => {
  const disk = newDisk(), p = open('yut', disk);
  p.g.startGame('pvp', null, 2);
  p.g.applyThrowResult(roll(-1)); // 대기 말뿐이라 0.9초 뒤 차례가 넘어간다
  const q = reopen('윷 둘 수 없는 결과', 'yut', p, disk);
  q.run(1000);
  eq('윷: 차례가 넘어감', [q.g.current, q.g.canThrow, q.g.results], ['p2', true, []]);
});
scenario('윷 빽도만 남음', () => {
  const p = open('yut', newDisk());
  p.g.startGame('pvp', null, 2);
  p.g.players.p1.tokens = [17, -1, -1, -1]; p.g.results = [roll(4), roll(-1)]; p.g.canThrow = false; p.g.phase = 'selectToken';
  p.g.applyChosen(0, { v: 4 });
  eq('윷: 쓸 수 없는 빽도만 남으면 차례가 넘어감', [p.g.players.p1.done, p.g.current, p.g.canThrow], [1, 'p2', true]);
});
scenario('윷 AI 차례', () => {
  const disk = newDisk(), p = open('yut', disk);
  p.g.startGame('ai', 'hard');
  Object.assign(p.g, { current: 'p2', results: [roll(2)], canThrow: false, busy: true }); // AI가 던지고 옮기기 직전
  const q = reopen('윷 AI 차례', 'yut', p, disk);
  q.run(1300);
  eq('윷: AI가 던져 둔 결과로 옮김', [q.g.players.p2.tokens.filter((t) => t === 2).length, q.g.results], [1, []]);
  q.run(3000);
  eq('윷: 내 차례', [q.g.current, q.g.canThrow, q.g.busy], ['p1', true, false]);
});
class FakeMat { // 윷가락이 끝없이 구르는 멍석
  constructor(g) { this.g = g; }
  open(o) { this.g.view = 'mat'; this.interactive = !!o.interactive; this.onShot = o.onShot; }
  close() { this.g.view = 'board'; }
  play() { return new Promise(() => {}); }
}
scenario('도깨비 윷 튕기는 중', () => {
  const disk = newDisk(), p = open('yut', disk, { mat: FakeMat });
  p.els['yut-rule-dokkaebi'].click(); p.g.startGame('pvp', null, 2);
  p.g.onThrow();
  const aim = YutFlick.aimPoint('도'), d = Math.hypot(aim.x - YutFlick.START.x, aim.y - YutFlick.START.y);
  p.g.mat.onShot((aim.x - YutFlick.START.x) / d * YutFlick.VMIN, (aim.y - YutFlick.START.y) / d * YutFlick.VMIN);
  const { result } = p.g.flick;
  p.close();
  const q = open('yut', disk, { mat: FakeMat });
  q.back.click();
  eq('도깨비 윷: 튕긴 결과가 정해진 뒤에는 다시 튕길 수 없음', [q.g.rule, q.g.nodes, q.g.view, q.g.results, q.g.canThrow],
    ['dokkaebi', p.g.nodes, 'board', result ? [result] : [], ['윷', '모'].includes(result?.name)]);
});
scenario('도깨비 주머니', () => {
  const disk = newDisk(), p = open('yut', disk);
  p.els['yut-rule-dokkaebi'].click(); p.g.startGame('pvp', null, 2);
  p.g.nodes = [2, 8, 12, 17, 21]; p.g.traps = [{ node: 14, strong: true }];
  p.g.players.p1.tokens[0] = 2; p.g.players.p2.tokens[0] = 6; p.g.canThrow = false;
  Object.assign(p.g, { pouch: 2, phase: 'pouch', busy: true });
  p.g.applyServerCard('swap', true);
  const q = reopen('도깨비 주머니 여는 중', 'yut', p, disk);
  q.run(1000);
  eq('도깨비 윷: 같은 카드로 칸을 고름', [q.g.phase, q.g.pickCard, q.g.spotOptions, q.g.traps], ['selectSpot', 'swap', [6], [{ node: 14, strong: true }]]);
  const r = reopen('칸 고르는 중', 'yut', q, disk); // 고르다 나갔다 와도 같은 카드
  r.run(1000);
  r.g.finishCard(r.g.pickCard, 6);
  eq('도깨비 윷: 자리를 바꾸고 다음 차례', [r.g.players.p1.tokens[0], r.g.players.p2.tokens[0], r.g.current, r.g.saveState().card], [6, 2, 'p2', null]);
});

// ─── 저장 규칙 ───
scenario('저장 규칙', () => {
  const disk = newDisk(), p = open('yut', disk);
  p.g.startGame('pvp', null, 3);
  p.restart.click(); p.els['yut-rule-dokkaebi'].click(); // 재시작을 눌러 규칙만 바꿔 보다가 나감
  eq('재시작 창에도 이어하기', offered(p), true);
  p.close();
  const key = Object.keys(disk.data)[0], saved = disk.data[key];
  const load = (value, away = 0) => { const at = clock.now, d = newDisk({ [key]: value }); clock.now += away; const q = open('yut', d); clock.now = at; return { q, d }; };
  const { q } = load(saved);
  q.back.click();
  eq('둘러본 규칙이 아니라 하던 판의 규칙', [q.g.rule, q.g.playerCount], ['basic', 3]);
  q.restart.click();
  q.g.players.p1.tokens[0] = 9; q.back.click();
  eq('이어 한 뒤 재시작했다 돌아오면 저장된 판이 아니라 방금 하던 판', [q.overlay.classList.contains('hidden'), q.g.players.p1.tokens[0]], [true, 9]);
  eq('23시간 59분 뒤', offered(load(saved, 24 * HOUR - 60e3).q), true);
  const old = load(saved, 24 * HOUR + 60e3);
  eq('24시간이 지나면 버림', [offered(old.q), old.d.data], [false, {}]);
  eq('버전이 다르면 버림', load(saved.replace(/"v":\d+/, '"v":0')).d.data, {});
  eq('깨진 저장은 버림', load('{"v":1,').d.data, {});
  const broken = load(saved.replace(/"players":\{.*?\}\}/, '"players":{"p1":5}')); // 불러오다 오류가 나도 새 판은 할 수 있다
  broken.q.back.click();
  eq('못 불러오는 판은 버리고 선택 창으로', [offered(broken.q), broken.q.overlay.classList.contains('hidden'), broken.d.data], [false, false, {}]);

  const fresh = load(saved); fresh.q.close();
  eq('시작하지 않고 나가면 저장된 판을 그대로 둠', fresh.d.data[key], saved);
  const online = load(saved); online.q.g.startGame('online'); online.q.close();
  eq('온라인 대전은 저장하지 않음', online.d.data[key], saved);
  const over = load(saved); over.q.back.click(); over.q.g.players.p1.done = 4; over.q.g.checkWin(); over.q.close();
  eq('끝난 판은 지움', over.d.data, {});

  const blocked = new Proxy({}, { get() { throw new Error('저장소 막힘'); } }), r = open('yut', blocked);
  r.g.startGame('pvp', null, 2); r.close();
  eq('저장이 막혀도 게임은 됨', [offered(r), r.g.players.p1.tokens.length], [false, 4]);
});

// ─── 사용자 브라우저에 남아 있는 저장 모양 ───
// 여기서 실패하면 저장 모양이 바뀐 것이다: replay.js의 SAVE_VERSION을 올리고 아래 예시를 새 모양으로 고친다
const fresh = { tokens: [-1, -1, -1, -1], done: 0, shieldNode: null };
const row = Array(15).fill(null), board = [[...row.slice(1), 'black'], ...Array(14).fill(row)];
const SAVED = {
  omok: { gameMode: 'pvp', difficulty: 'normal', board, turn: 'white', timeLeft: 21, last: [0, 14] },
  alkkagi: { variant: 'classic', gameMode: 'ai', difficulty: 'easy', turn: 'black', isSimulating: false, obstacles: [],
    marbles: [{ color: 'red', x: 100, y: 120, vx: 0, vy: 0, r: 22, alive: true }, { color: 'blue', x: 400.5, y: 130, vx: 0, vy: 0, r: 22, alive: true }] },
  yut: { gameMode: 'pvp', difficulty: 'normal', rule: 'dokkaebi', seats: ['black', 'white', 'green'], turn: 'green', players: { p1: { tokens: [99, 4, 4, -1], done: 1, shieldNode: 4 }, p2: fresh, p3: fresh, p4: fresh },
    nodes: [3, 9], traps: [{ node: 6, strong: false }], results: [{ v: 4, name: '윷' }], canThrow: true, phase: 'selectToken', pouch: null, card: null, flick: null },
};
for (const page of Object.keys(PAGES)) scenario(`${page} 예전 저장`, () => {
  const p = open(page, newDisk());
  p.g.loadState(JSON.parse(plain(SAVED[page])));
  eq(`${page}: 저장 모양이 바뀌었으면 SAVE_VERSION을 올린다`, p.g.saveState(), SAVED[page]);
});

if (failed) { console.error(`${failed}개 실패`); process.exit(1); }
console.log('OK: 이어하기 오목·알까기·윷놀이');

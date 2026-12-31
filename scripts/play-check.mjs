// 실제 브라우저 자동 대국: dist/를 시험 서버로 띄우고 크롬(휴대폰 크기)에서 게임마다 진짜로 눌러 한 판씩 둔다.
// 가짜 화면 점검(replay-check 등)이 못 잡는 것을 본다: 게임이 겹쳐 돎, 버튼을 다른 것이 덮음, 판과 그림이 다름, 온라인 두 화면이 어긋남.
// 실행: node scripts/build-dist.mjs && node scripts/play-check.mjs [이름 일부]   (main 푸시 때 .githooks/pre-push가 자동 실행)
import { spawn } from 'node:child_process';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import wrangler from 'wrangler';

const PARALLEL = 8;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// [이름, 페이지, window의 게임, { local·ai·online: 시작할 때 누를 것 }, 결과 창, 다시 하기]
const mode = (p) => ({ local: [`#${p}-pvp-btn`], ai: [`#${p}-ai-select-btn`, `#${p}-normal-btn`], online: [`#${p}-online-select-btn`, '#online-create-btn'] });
const before = (first, m) => Object.fromEntries(Object.entries(m).map(([k, v]) => [k, [...first, ...v]]));
const omokBtn = (step, n) => `#step-${step} .mode-btn >> nth=${n}`;
const GAMES = [
  ['오목', 'omok', 'omokGame', { local: [omokBtn('mode', 0)], ai: [omokBtn('mode', 2), omokBtn('difficulty', 1)], online: [omokBtn('mode', 1), '#online-create-btn'] }, 'win-overlay', 'modal-reset-btn'],
  ['사목', 'connect4', 'c4Game', mode('c4'), 'c4-win-overlay', 'c4-modal-reset'],
  ['리버시', 'reversi', 'reversiGame', mode('rev'), 'rev-win-overlay', 'rev-modal-reset'],
  ['점과 상자', 'dots', 'dotsGame', mode('dots'), 'dots-win-overlay', 'dots-modal-reset'],
  ['체스', 'chess', 'chessGame', mode('chess'), 'chess-win-overlay', 'chess-modal-reset'],
  ['틱택토', 'tictactoe', 'tttGame', before(['#variant-classic'], mode('ttt')), 'ttt-win-overlay', 'ttt-modal-reset'],
  ['얼티밋 틱택토', 'tictactoe', 'uttGame', before(['#variant-ultimate'], { ...mode('uttt'), online: ['#uttt-online-select-btn', '#uttt-online-create-btn'] }), 'uttt-win-overlay', 'uttt-modal-reset'],
  ['알까기', 'alkkagi', 'alkkagiGame', before(['#ak-classic-btn'], mode('ak')), 'ak-win-overlay', 'ak-modal-reset'],
  ['딱지치기', 'ttakji', 'ttakjiGame', { local: ['#tj-pvp-btn'], ai: ['#tj-ai-btn', '#tj-normal-btn'], online: ['#tj-online-btn', '#online-create-btn'] }, 'tj-win-overlay', 'tj-modal-reset'],
  ['숫자야구', 'number-baseball', 'baseballGame', { local: ['#bb-solo-btn', '#bb-d3-btn'], ai: ['#bb-ai-btn', '#bb-d3-btn', '#bb-normal-btn'], online: ['#bb-online-btn', '#online-create-btn', '#bb-d3-btn'] }, 'bb-win-overlay', 'bb-modal-reset'],
  ['윷놀이', 'yut', 'yutGame', { ...before(['#yut-rule-basic'], mode('yut')), local: ['#yut-rule-basic', '#yut-pvp-btn', '#yut-count-2'] }, 'yut-win-overlay', 'yut-modal-reset'],
  ['도깨비 윷', 'yut', 'yutGame', { ...before(['#yut-rule-dokkaebi'], mode('yut')), local: ['#yut-rule-dokkaebi', '#yut-pvp-btn', '#yut-count-3'] }, 'yut-win-overlay', 'yut-modal-reset'],
  ['스도쿠', 'sudoku', 'sudokuGame', { local: ['#sudoku-solo-btn', '#sudoku-easy-btn'], ai: ['#sudoku-ai-btn', '#sudoku-easy-btn'] }, 'sudoku-win-overlay', 'sudoku-modal-reset'],
  ['지뢰찾기', 'minesweeper', 'mineGame', { local: ['#mine-easy-btn'] }, 'mine-win-overlay', 'mine-modal-reset'],
  ['2048', '2048', 'g2048Game', { local: [] }, 'g2048-over-overlay', 'g2048-retry-btn'],
  ['사다리타기', 'ladder', 'ladderGame', { local: ['#ladder-mode-overlay [data-n="4"]'] }],
  ['볼링', 'bowling', 'bowlingGame', { local: ['#bw-pvp-btn', '#bw-extreme-btn', '#bw-len-5'], ai: ['#bw-ai-btn', '#bw-classic-btn', '#bw-len-5', '#bw-normal-btn'], online: ['#bw-online-btn', '#online-create-btn', '#bw-extreme-btn', '#bw-len-5'] }, 'bw-win-overlay', 'bw-modal-reset'],
];

// ─── 브라우저 안에서 도는 부분 ───
// 게임마다 over 끝났나, mine 이 화면 앞의 사람이 둘 차례인가, move 다음 수에 누를 것들, wrong 화면이 판과 다른 이유
// state 판(누르면 바뀌어야 한다), shared 온라인 두 화면이 같아야 하는 것(없으면 state)
// 누를 것: 선택자·요소 | { x, y } 캔버스 좌표 | { drag: [x1, y1, x2, y2] } | { key } | { wait } | 직전에 계산할 함수
function inPage(names) {
  const made = {};
  for (const n of names) { // 게임 객체가 두 번 만들어지면 한 화면에서 두 개가 겹쳐 돈다
    let v; made[n] = 0;
    Object.defineProperty(window, n, { configurable: true, get: () => v, set: (x) => { v = x; made[n]++; } });
  }
  // 시작하면 판이 화면에 맞게 부드럽게 올라간다(fx.js). 느린 컴퓨터에서는 올라가기 전 자리를 누르게 되므로 한 번에 옮긴다
  const scroll = Element.prototype.scrollIntoView;
  Element.prototype.scrollIntoView = function (o) { scroll.call(this, { ...o, behavior: 'instant' }); };
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const $$ = (s) => [...document.querySelectorAll(s)];
  const ai = (g, turn) => g.gameMode === 'ai' && turn;
  // 먼저 두는 쪽은 가운데 줄을 이어 빨리 끝내고, 나중 쪽은 위아래 끝줄에 띄엄띄엄 둔다
  const line = (board, first) => {
    const n = board.length, cells = [];
    for (const r of first ? [7, 8, 6, 9, 5] : [0, n - 1, 2, n - 3]) for (let c = first ? 3 : 0; c < n; c += first ? 1 : 2) if (!board[r][c]) cells.push([r, c]);
    return cells[0];
  };
  const FOOLS_MATE = ['f2f3', 'e7e5', 'g2g4', 'd8h4'];
  const yut = {
    over: (g) => g.isGameOver,
    busy: (g) => g.busy,
    mine: (g) => g.canPick() && !(g.phase === 'throw' && !g.canThrow),
    state: (g) => [g.current, g.order.map((k) => g.players[k]), g.results.map((r) => r.name), g.canThrow, g.traps, g.pouch],
    move: (g) => {
      if (g.phase === 'selectSpot') return [g.nodePos(g.spotOptions[0])];
      if (g.canThrow) return ['#yut-throw-btn', ...(g.rule === 'dokkaebi' ? [() => { // 멍석에서 아래로 당겼다 놓는다
        const s = g.mat.toCanvas(YutFlick.START.x, YutFlick.START.y), W = g.W;
        return { drag: [s.x, s.y - W * 0.3, s.x + W * (Math.random() - 0.5) * 0.1, s.y - W * (0.3 - 0.12 - Math.random() * 0.12)] };
      }] : [])];
      const who = g.current, i = pick(g.movableTokens().filter((t) => g.computeDestOptions(t).length));
      return [g.tokenScreenPos(i), () => {
        const at = (t) => g.players[who].tokens[t];
        if (g.selectedToken == null || at(g.selectedToken) !== at(i)) throw new Error(`${who}의 ${at(i)}번 칸 말을 눌렀는데 ${g.selectedToken == null ? '아무것도' : `${at(g.selectedToken)}번 칸 말이`} 선택됨`);
        return pick(g.destOptions);
      }];
    },
    wrong: (g) => {
      const text = g.throwResultEl.textContent, want = g.results.map((r) => `(${r.v})`).join();
      return !/낙|Out/.test(text) && (text.match(/\(-?\d\)/g) ?? []).join() !== want && `결과 글자 "${text}", 남은 결과 ${want || '없음'}`;
    },
  };
  const BOTS = {
    omokGame: {
      over: (g) => g.isGameOver, mine: (g) => !ai(g, g.currentTurn === 'white'), state: (g) => [g.board, g.currentTurn],
      move: (g) => { const [r, c] = line(g.board, g.currentTurn === 'black'); return [`.cell[data-row="${r}"][data-col="${c}"]`]; },
      wrong: (g) => $$('#board .stone').length !== g.board.flat().filter(Boolean).length && '화면의 돌 수가 판과 다름',
    },
    c4Game: {
      over: (g) => g.isGameOver, mine: (g) => !g.isAIThinking && !ai(g, g.turnColor === 'yellow'), state: (g) => [g.board, g.turnColor],
      move: (g) => { const [r, c] = line(g.board, g.turnColor === 'red'); return [{ x: g.boardLeft + c * g.cellSize, y: g.boardTop + r * g.cellSize }]; },
    },
    reversiGame: {
      over: (g) => g.isGameOver, mine: (g) => !g.isAIThinking && !ai(g, g.currentTurn === 'white'), state: (g) => [g.board, g.currentTurn],
      move: (g) => { const m = pick(g.getValidMoves(g.currentTurn)); return [{ x: g.boardPad + (m.c + 0.5) * g.cellSize, y: g.boardPad + (m.r + 0.5) * g.cellSize }]; },
    },
    dotsGame: {
      over: (g) => g.isGameOver, mine: (g) => !g.isAIThinking && !ai(g, g.turnColor === 'blue'), state: (g) => [g.hLines, g.vLines, g.turnColor],
      move: (g) => { const m = pick(g.getAvailableMoves()), a = g.point(m.r, m.c), h = g.cellSize / 2; return [m.type === 'h' ? { x: a.x + h, y: a.y } : { x: a.x, y: a.y + h }]; },
    },
    chessGame: {
      over: (g) => g.chess.game_over(), mine: (g) => !g.isThinking && !ai(g, g.chess.turn() === 'b'), state: (g) => g.chess.fen(),
      move: (g) => { const m = pick(g.chess.moves({ verbose: true })), s = g.gameMode === 'ai' ? m.from + m.to : FOOLS_MATE[g.chess.history().length]; return [`[data-sq="${s.slice(0, 2)}"]`, `[data-sq="${s.slice(2)}"]`]; },
      wrong: (g) => $$('.chess-sq .chess-piece').length !== g.chess.board().flat().filter(Boolean).length && '화면의 말 수가 판과 다름',
    },
    tttGame: {
      over: (g) => g.isGameOver, mine: (g) => !ai(g, g.turnColor !== g.human), state: (g) => [g.board, g.turnColor],
      move: (g) => { const empty = g.board.map((c, i) => (c ? -1 : i)).filter((i) => i >= 0); return [`.ttt-cell[data-idx="${g.turnColor === 'X' ? empty[0] : empty.find((i) => i > 2) ?? empty[0]}"]`]; },
    },
    uttGame: {
      over: (g) => g.isGameOver, mine: (g) => !g.isAIThinking && !ai(g, g.current !== g.human), state: (g) => [g.boards, g.current],
      move: (g) => { const m = pick(g.legalMoves()); return [$$(`.uttt-sb[data-sb="${m.sb}"] .uttt-cell`)[m.c]]; },
    },
    alkkagiGame: {
      over: (g) => g.isGameOver, busy: (g) => g.isSimulating, mine: (g) => !g.isAIThinking && !ai(g, g.turnColor === 'blue'),
      state: (g) => [g.marbles.map((m) => m.alive && [Math.round(m.x), Math.round(m.y)]), g.turnColor],
      move: (g) => { // 가장 가까운 상대 알 쪽으로: 반대로 당겼다 놓는다
        const live = g.marbles.filter((m) => m.alive), far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
        const [a, b] = live.filter((m) => m.color === g.turnColor).flatMap((x) => live.filter((m) => m.color !== g.turnColor).map((y) => [x, y])).sort((p, q) => far(...p) - far(...q))[0];
        const k = 60 / far(a, b);
        return [{ drag: [a.x, a.y, a.x - (b.x - a.x) * k, a.y - (b.y - a.y) * k] }];
      },
    },
    ttakjiGame: {
      over: (g) => g.phase === 'over', busy: (g) => ['wait', 'anim', 'gauge'].includes(g.phase), mine: (g) => g.canAct(), state: (g) => [g.counts, g.k, g.currentTurn],
      move: (g) => [{ x: g.canvas.width * (0.3 + Math.random() * 0.4), y: g.canvas.height * (0.3 + Math.random() * 0.4) }, '#tj-hit-btn', { wait: 500 }, '#tj-hit-btn'],
    },
    bowlingGame: {
      over: (g) => g.phase === 'over', busy: (g) => ['roll', 'result'].includes(g.phase), mine: (g) => g.canThrow, state: (g) => [g.players.map((p) => p.f), g.who],
      move: (g) => { // 공 하나에 4초쯤 걸린다. 둘이 할 때는 앞의 네 프레임을 채워 두고 마지막 프레임·결과 창·다시 하기까지 본다
        if (g.mode === 'pvp' && !g.players[1].f[0].length) for (const p of g.players) for (let i = 0; i < 4; i++) p.f[i] = [3, 4];
        const r = g.canvas.width / g.W, [x, y] = g.at(g.ball.x, 0), up = g.throwMode === 'swipe' ? -0.3 : 0.2;
        return [{ drag: [x * r, y * r, (x + g.unit * 0.02) * r, (y + g.unit * up) * r] }];
      },
      wrong: (g) => $$('#bw-board .m .sum').map((el) => +el.textContent).join() !== [0, 1].map((i) => g.score(i)).join() && '점수판 합계가 판과 다름',
    },
    baseballGame: {
      over: (g) => g.phase === 'over', mine: (g) => g.canInput(), state: (g) => [g.phase, g.history.length, !!(g.mySecret || g.pendingSecret)],
      shared: (g) => [g.phase, g.history.length], // 비밀 숫자는 한 사람씩 정한다
      move: (g) => { // 온라인은 black=123, white=456으로 정하고 두 번째 추측에 맞힌다
        const black = g.myColor !== 'white', online = g.mode === 'online';
        const code = g.phase === 'setup' ? (black ? '123' : '456') : g.history.length < (online ? 2 : 1) ? '789' : online ? (black ? '456' : '123') : g.oppSecret;
        return [...[...code].map((d) => `.bb-key[data-d="${d}"]`), '#bb-ok'];
      },
    },
    yutGame: yut,
    sudokuGame: {
      over: (g) => g.isGameOver, mine: (g) => !g.isAIThinking, state: (g) => [g.cells, g.owner, g.current],
      move: (g) => { const i = g.cells.findIndex((v) => !v); return [`.sudoku-cell[data-idx="${i}"]`, $$('.sudoku-num')[g.solution[i] - 1]]; },
    },
    mineGame: {
      over: (g) => g.isGameOver, mine: () => true, state: (g) => g.cells.map((c) => !!c.open),
      move: (g) => [g.boardEl.children[g.firstClick ? 40 : g.cells.findIndex((c) => !c.open && !c.mine)]],
    },
    g2048Game: {
      over: (g) => g.over, mine: () => true, state: (g) => g.grid,
      move: () => ['ArrowLeft', 'ArrowDown', 'ArrowRight', 'ArrowUp'].map((key) => ({ key })),
    },
    ladderGame: {
      over: () => $$('.ladder-result-input').length > 0 && $$('.ladder-result-input:not(.landed)').length === 0, mine: () => true,
      state: () => $$('.landed').length, move: () => [...$$('.ladder-top-btn').flatMap((el) => [el, { key: 'A' }]), '#ladder-revealall-btn'],
    },
  };
  let steps = [];
  const frame = () => new Promise(requestAnimationFrame);
  window.bot = {
    made,
    look(name) {
      const g = window[name], b = BOTS[name], over = b.over(g), busy = !!b.busy?.(g);
      return { over, busy, mine: !over && !busy && !(g.gameMode === 'online' && g.inputLocked) && b.mine(g), state: JSON.stringify(b.state(g)), shared: JSON.stringify((b.shared ?? b.state)(g)) };
    },
    async wrong(name) { // 판과 화면이 다르면 그 이유
      const g = window[name], c = g.canvas;
      // 지금 그림과 판을 새로 그린 그림을 비교한다. 애니메이션이 막 시작한 때는 한 장면 늦을 수 있어 세 번까지 본다
      const stale = () => { const shown = c.toDataURL(); g.draw(); return shown !== c.toDataURL(); };
      let n = 0;
      while (c && g.view !== 'mat' && stale()) { if (++n === 3) return '그림이 실제 판과 다름'; await frame(); }
      return BOTS[name].wrong?.(g) || null;
    },
    plan(name) { steps = BOTS[name].move(window[name]); return steps.length; },
    async step(name, i) { // 누를 자리를 화면 좌표로. 움직이는 중이면 멈출 때까지 기다린다
      const g = window[name], s = typeof steps[i] === 'function' ? steps[i]() : steps[i];
      if (s.key || s.wait) return s;
      const spot = s.x != null || s.drag, el = spot ? g.canvas : typeof s === 'string' ? document.querySelector(s) : s;
      if (!el) throw new Error(`누를 것이 없음: ${s}`);
      const inside = (r) => r.top >= 0 && r.bottom <= innerHeight;
      if (!inside(el.getBoundingClientRect())) el.scrollIntoView({ block: 'center', behavior: 'instant' });
      let r = el.getBoundingClientRect();
      for (let same = 0; same < 2;) { await frame(); const n = el.getBoundingClientRect(); same = n.top === r.top && n.left === r.left && n.width === r.width ? same + 1 : 0; r = n; }
      const at = (x, y) => [r.left + x * r.width / el.width, r.top + y * r.height / el.height];
      const [x, y] = s.drag ? at(s.drag[0], s.drag[1]) : spot ? at(s.x, s.y) : [r.left + r.width / 2, r.top + r.height / 2];
      const top = document.elementFromPoint(x, y);
      if (!el.contains(top) && !top?.contains(el)) throw new Error(`${spot ? '판' : s.id || s} 위를 ${top ? `<${top.tagName.toLowerCase()} id="${top.id}" class="${top.className}">` : '화면 밖'}이 덮음`);
      if (el.disabled) throw new Error(`${el.id || el.className} 버튼이 꺼져 있음`);
      return s.drag ? { from: [x, y], to: at(s.drag[2], s.drag[3]) } : { x, y };
    },
  };
}

// ─── 조종하는 부분 ───
const server = await wrangler.unstable_startWorker({
  config: new URL('../wrangler.jsonc', import.meta.url).pathname.replace(/^\/(\w:)/, '$1'),
  dev: { server: { port: 0 }, inspector: false, persist: false, watch: false, logLevel: 'error' },
});
const base = String(await server.url).replace(/\/$/, '');

async function open(browser, path, bad) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, locale: 'ko-KR' });
  await ctx.route((u) => u.origin !== base, (r) => r.abort()); // 광고·글꼴·통계에 요청하지 않는다
  await ctx.addInitScript(inPage, [...new Set(GAMES.map((g) => g[2]))]);
  const p = await ctx.newPage();
  p.setDefaultTimeout(30000); // 배터리로 도는 노트북은 여러 화면을 여는 데 8초를 넘긴다
  p.on('pageerror', (e) => bad.push(`오류: ${e.message}`));
  const api = (r) => r.url().startsWith(`${base}/api/`); // 화면에는 "방 생성에 실패했습니다"만 나오므로 이유를 남긴다
  p.on('response', async (r) => { if (api(r) && r.status() >= 400) bad.push(`서버 응답 ${r.status()}: ${(await r.text().catch(() => '')).slice(0, 200)}`); });
  p.on('requestfailed', (r) => { if (api(r)) bad.push(`서버에 닿지 못함: ${r.failure()?.errorText}`); });
  p.on('websocket', (w) => w.on('framereceived', (f) => { const m = JSON.parse(f.payload); if (m.type === 'rejected' || m.type === 'error') bad.push(`서버가 거절: ${m.reason ?? m.code}`); }));
  await p.goto(base + path, { waitUntil: 'load' });
  const twice = Object.entries(await p.evaluate(() => window.bot.made)).filter(([, n]) => n > 1);
  if (twice.length) bad.push(`게임이 겹쳐 돎: ${twice.map(([k, n]) => `${k} ${n}개`).join()}`);
  return p;
}
const look = (p, name) => p.evaluate((n) => window.bot.look(n), name);

// 조건이 될 때까지 기다린다. 늦으면 무엇을 기다렸는지 알린다
// f가 moving(판)을 부르면 판이 바뀔 때마다 시간을 다시 센다: 도깨비 윷 AI는 주머니를 연달아 밟으면 한 차례가 14초를 넘는다
async function until(what, ms, f) {
  let end = Date.now() + ms, last;
  const moving = (now) => { if (now !== last) { last = now; end = Date.now() + ms; } };
  for (;;) {
    const v = await f(moving);
    if (v) return v;
    if (Date.now() > end) throw new Error(`${ms / 1000}초를 기다려도 ${typeof what === 'function' ? what() : what}`);
    await sleep(40);
  }
}

// 한 수: 실제로 누르고, 판이 바뀌고 연출이 끝날 때까지 기다린다
async function move(p, name) {
  const { state } = await look(p, name);
  const n = await p.evaluate((g) => window.bot.plan(g), name);
  for (let i = 0; i < n; i++) {
    const s = await p.evaluate(([g, k]) => window.bot.step(g, k), [name, i]);
    if (s.wait) await sleep(s.wait);
    else if (s.key) await p.keyboard.press(s.key);
    else if (s.from) { await p.mouse.move(...s.from); await p.mouse.down(); await p.mouse.move(...s.to, { steps: 4 }); await p.mouse.up(); }
    else await p.touchscreen.tap(s.x, s.y);
  }
  await until('눌렀는데 판이 그대로임', 12000, async (moving) => { const l = await look(p, name); moving(l.state); return l.state !== state && !l.busy; });
}

async function check(p, name) {
  const wrong = await p.evaluate((n) => window.bot.wrong(n), name);
  if (wrong) throw new Error(wrong);
}

// 끝났거나, 정한 수·시간을 채울 때까지 둔다. 사람 차례가 안 오면 멈춘 것이다
async function play(ps, name, moves, ms) {
  let n = 0;
  for (const end = Date.now() + ms; n < moves && Date.now() < end; n++) {
    let differ;
    const turn = await until(() => (differ ? '두 화면의 판이 다름' : '다음 차례가 오지 않음'), 15000, async (moving) => {
      const ls = await Promise.all(ps.map((p) => look(p, name)));
      moving(ls.map((l) => l.state).join());
      differ = new Set(ls.map((l) => l.shared)).size > 1;
      if (ls.every((l) => l.over)) return 'over';
      if (differ) return null; // 온라인: 두 화면의 판이 같아진 뒤에만 다음 수를 둔다
      return ps[ls.findIndex((l) => l.mine)];
    });
    if (turn === 'over') return { n, over: true };
    await move(turn, name);
    await check(turn, name);
    // 사람보다 빨라 서버의 요청 제한(guards.mjs, 한 사람이 10초에 40번)에 걸린다. 윷놀이는 한 사람이 잇달아 보내 더 쉰다
    if (ps.length > 1) await sleep(name === 'yutGame' ? 350 : 150);
  }
  return { n, over: false };
}

async function run(browser, [label, page, name, paths, overlay, replay], kind, bad) {
  const ps = [];
  try {
    ps.push(await open(browser, `${kind === 'ai' ? '/en' : ''}/${page}`, bad)); // AI 대전은 영어 페이지에서 둔다
    for (const s of paths[kind]) await ps[0].locator(s).tap();
    if (kind === 'online') {
      const code = await until('방 코드가 나오지 않음', 30000, () => ps[0].evaluate(() => document.getElementById('room-code').textContent.match(/^[A-Z0-9]{6}$/)?.[0]));
      ps.push(await open(browser, `/${page}?room=${code}`, bad));
      if (page === 'yut') await ps[0].locator('#room-start-btn:not([disabled])').tap();
      for (const p of ps) await p.locator('#room-panel').waitFor({ state: 'hidden' });
    }
    const visible = (id, on) => Promise.all(ps.map((p) => p.locator(`#${id}`).waitFor({ state: on ? 'visible' : 'hidden' })));
    // AI는 몇 수만 주고받는다. 온라인·같은 기기는 끝까지 두되 오래 걸리는 게임은 시간에서 끊는다
    let r = await play(ps, name, kind === 'ai' ? 4 : 400, 22000), note = r.over ? '끝까지' : '도중까지';
    if (!r.n) throw new Error('한 수도 못 둠');
    if (r.over && overlay) {
      await visible(overlay, true);
      if (kind === 'online') { // 재대결: 둘 다 눌러야 시작한다
        for (const p of ps) await p.locator(`#${paths.online.at(-1).includes('uttt') ? 'uttt-' : ''}online-rematch-btn`).tap();
        if (page === 'yut') await ps[0].locator('#room-start-btn:not([disabled])').tap({ timeout: 3000 }).catch(() => {});
      } else await ps[0].locator(`#${replay}`).tap();
      await visible(overlay, false);
      if (!(await play(ps, name, 2, 8000)).n) throw new Error('다시 시작한 판에서 한 수도 못 둠');
      note += '+다시';
    }
    return `${r.n}수 ${note}`;
  } catch (e) {
    // Playwright 오류는 첫 줄 뒤에 무엇을 기다렸고 무엇이 막았는지가 나온다
    const lines = e.message.replace(/\x1b\[\d+m/g, '').split('\n');
    bad.push([lines[0].replace(/^page\.evaluate: (Error: )?/, ''), lines.find((l) => /intercepts/.test(l)) ?? lines.find((l) => /waiting for/.test(l))].filter(Boolean).join(' '));
    for (const [i, p] of ps.entries()) {
      const file = join(tmpdir(), `play-check-${label.replaceAll(' ', '-')}-${kind}-${i}.png`);
      await p.screenshot({ path: file }).then(() => bad.push(`화면: ${file}`), () => {});
    }
  } finally {
    await Promise.all(ps.map((p) => p.context().close()));
  }
}

// 컴퓨터 화면: 판이 화면 높이에 맞게 커졌나, 옆 광고가 게임이나 화면 끝에 닿지 않나. 창 크기를 바꿔 가며 본다. [판, 1920×945에서 최소 폭]
const BOARD = { yut: ['#yut-canvas', 590], alkkagi: ['#alkkagi-canvas', 590] };
async function desktop(browser, [label, page, , paths]) {
  const bad = [], ctx = await browser.newContext({ viewport: { width: 1280, height: 627 }, locale: 'ko-KR' });
  try {
    await ctx.route((u) => u.origin !== base, (r) => r.abort());
    const p = await ctx.newPage();
    p.setDefaultTimeout(30000);
    await p.goto(`${base}/${page}`, { waitUntil: 'load' });
    for (const s of paths.local) await p.locator(s).click();
    for (const [width, height] of [[1280, 627], [1920, 945]]) {
      await p.setViewportSize({ width, height });
      bad.push(...(await p.evaluate(async ([sel, min]) => {
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        const out = [], stage = document.querySelector('.game-stage.playing'), box = (e) => e.getBoundingClientRect();
        if (sel) {
          const b = box(document.querySelector(sel));
          if (b.height > innerHeight - 8) out.push(`판(${Math.round(b.height)})이 화면보다 큼`);
          if (innerWidth === 1920 && b.width < min) out.push(`판이 ${Math.round(b.width)}로 작음(최소 ${min})`);
        }
        const ad = document.querySelector('.ad-side');
        if (ad && stage.contains(ad)) {
          const a = box(ad), edge = Math.max(...[...stage.children].filter((e) => e !== ad).map(box).filter((r) => r.width).map((r) => r.right));
          if (a.left - edge < 24) out.push(`옆 광고가 게임에서 ${Math.round(a.left - edge)}px밖에 안 떨어짐`);
          if (a.right > document.documentElement.clientWidth) out.push('옆 광고가 화면 밖으로 잘림');
        }
        return out;
      }, BOARD[page] ?? [])).map((m) => `${width}×${height}: ${m}`));
    }
  } catch (e) { bad.push(e.message.split('\n')[0]); }
  await ctx.close();
  if (bad.length) { failed++; console.error(`FAIL ${label} 컴퓨터 화면 — ${bad.join('\n     ')}`); }
}

const jobs = GAMES.flatMap((g) => Object.keys(g[3]).map((kind) => [g, kind]))
  .filter(([g, kind]) => `${g[0]} ${g[1]} ${kind}`.includes(process.argv[2] ?? ''))
  .sort((a, b) => (b[1] === 'online') - (a[1] === 'online')); // 오래 걸리는 온라인부터
const total = jobs.length;
const screens = [...new Set(jobs.map(([g]) => g))];
// 화면 없이 되는 확인(주요 페이지·옛 주소 이동·404)을 같은 서버로 먼저 한다
const smoke = await new Promise((done) => spawn(process.execPath, [fileURLToPath(new URL('smoke.mjs', import.meta.url)), base], { stdio: ['ignore', 'ignore', 'inherit'] }).on('close', done));
let failed = smoke === 0 ? 0 : 1;
await Promise.all(Array.from({ length: Math.min(PARALLEL, total) }, async () => {
  const browser = await chromium.launch({ channel: 'chrome' }); // 줄마다 따로 띄운다: 하나에 몰면 그리기가 밀려 몇 배 느려진다
  for (let job; (job = jobs.shift());) {
    const bad = [], t = Date.now(), done = await run(browser, ...job, bad), name = `${job[0][0]} ${job[1]}`;
    if (bad.length) { failed++; console.error(`FAIL ${name} — ${[...new Set(bad)].join('\n     ')}`); }
    else console.log(`ok   ${name}: ${done} (${((Date.now() - t) / 1000).toFixed(1)}초)`);
  }
  for (let g; (g = screens.shift());) await desktop(browser, g);
  await browser.close();
}));
await server.dispose();
if (failed || !total) { console.error(`${failed}개 실패 / ${total}개`); process.exit(1); }
console.log(`OK: 실제 브라우저 자동 대국 ${total}개`);

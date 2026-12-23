// AI 난이도 실측: 실제 게임 코드의 AI끼리 대국시켜 승률과 한 수 계산 시간을 잰다.
// 오목·사목·틱택토(기본·얼티메이트)·체스. 윷놀이·리버시·점잇기는 각 *-ai-check.mjs가 잰다.
// 실행: node scripts/ai-benchmark.mjs [게임...]   (체스는 사이트와 같은 chess.js 0.10.3을 cdnjs에서 받는다)
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const root = new URL('../', import.meta.url);
const read = f => readFileSync(new URL(f, root), 'utf8');
const strip = src => src.replace(/window\.\w+\s*=\s*new \w+\(\);?/g, ''); // DOM 생성자 호출 제거
function load(files, cls) {
  const ctx = vm.createContext({ Math, Date, console });
  for (const f of files) vm.runInContext(strip(read(f)), ctx);
  vm.runInContext(`globalThis.__C = ${cls};`, ctx);
  return () => Object.create(ctx.__C.prototype);
}
const rand = a => a[Math.floor(Math.random() * a.length)];
const times = {};
function timed(key, fn) { const t = performance.now(); const r = fn(); (times[key] ??= []).push(performance.now() - t); return r; }

// ── 오목·사목: 15×15, AI는 백(노랑) 쪽으로만 두므로 반대편 차례엔 색을 바꿔 묻는다 ──
function gomokuGame(make, size, [first, second], label) {
  return (diff) => {
    const g = make(); g.boardSize = size; g.ROWS = size; g.COLS = size;
    const b = Array.from({ length: size }, () => Array(size).fill(null));
    const swap = x => x.map(r => r.map(c => (c === first ? second : c === second ? first : c)));
    let turn = first;
    for (let ply = 0; ply < size * size; ply++) {
      let r, c;
      if (ply < 2) { do { r = 5 + Math.floor(Math.random() * 5); c = 5 + Math.floor(Math.random() * 5); } while (b[r][c]); } // 시작 2수는 중앙 근처 무작위
      else {
        g.difficulty = diff[turn]; g.board = turn === second ? b : swap(b);
        ({ r, c } = timed(`${label}:${diff[turn]}`, () => g.getBestMove()));
      }
      b[r][c] = turn; g.board = b;
      if (g.checkWin(r, c)) return turn;
      turn = turn === first ? second : first;
    }
    return 'draw';
  };
}

// ── 틱택토 기본: AI는 O 쪽 ──
function tttGame(make) {
  return (diff) => {
    const g = make(); g.ai = 'O'; g.human = 'X';
    g.WINS = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]]; // 생성자에서 만드는 값
    const b = Array(9).fill(null);
    for (let ply = 0, turn = 'X'; ply < 9; ply++, turn = turn === 'X' ? 'O' : 'X') {
      g.difficulty = diff[turn];
      g.board = turn === 'O' ? b : b.map(v => (v === 'X' ? 'O' : v === 'O' ? 'X' : v));
      const i = g.getAIMove();
      b[i] = turn;
      if (g.getWinLine(b, turn)) return turn;
    }
    return 'draw';
  };
}

// ── 얼티메이트: AI는 O 쪽 ──
function utttGame(make) {
  return (diff) => {
    const g = make(); g.ai = 'O'; g.human = 'X';
    g.BOARD_W = [3,2,3, 2,4,2, 3,2,3]; // 클래스 필드(생성자에서 만들어짐)
    let s = { boards: Array.from({ length: 9 }, () => Array(9).fill(null)), boardWinner: Array(9).fill(null), activeBoard: null };
    const flip = v => (v === 'X' ? 'O' : v === 'O' ? 'X' : v);
    for (let turn = 'X'; ; turn = turn === 'X' ? 'O' : 'X') {
      g.difficulty = diff[turn];
      g.boards = turn === 'O' ? s.boards : s.boards.map(x => x.map(flip));
      g.boardWinner = turn === 'O' ? s.boardWinner : s.boardWinner.map(flip);
      g.activeBoard = s.activeBoard;
      if (!g.legalMoves().length) return 'draw';
      const { sb, c } = timed(`uttt:${diff[turn]}`, () => g.getAIMove());
      s = g.applyState(s, sb, c, turn);
      const big = g.winnerOf(s.boardWinner.map(w => (w === 'X' || w === 'O' ? w : null)));
      if (big) return big;
    }
  };
}

// ── 체스: 엔진은 흑 쪽으로만 두므로 백 차례엔 판을 뒤집은 FEN으로 묻는다 ──
async function chessGame() {
  const lib = await (await fetch('https://cdnjs.cloudflare.com/ajax/libs/chess.js/0.10.3/chess.min.js')).text();
  const ctx = vm.createContext({ Math, Date, console });
  vm.runInContext(lib, ctx);
  for (const f of ['chess-ai.js', 'chess.js']) vm.runInContext(strip(read(f)), ctx);
  const proto = vm.runInContext('ChessGame', ctx).prototype;
  const swapCase = s => s.replace(/[a-zA-Z]/g, ch => (ch === ch.toUpperCase() ? ch.toLowerCase() : ch.toUpperCase()));
  const mir = sq => sq[0] + (9 - Number(sq[1]));
  const mirrorFen = fen => {
    const [b, t, c, ep, h, f] = fen.split(' ');
    return [b.split('/').reverse().map(swapCase).join('/'), t === 'w' ? 'b' : 'w',
      c === '-' ? '-' : [...'KQkq'].filter(x => swapCase(c).includes(x)).join(''), ep === '-' ? '-' : mir(ep), h, f].join(' ');
  };
  const VAL = { p: 1, n: 3, b: 3, r: 5, q: 9, k: 0 };
  return (diff) => {
    const real = new ctx.Chess();
    const g = Object.create(proto);
    let ply = 0;
    while (!real.game_over() && ply < 200) {
      if (ply < 4) { real.move(rand(real.moves())); ply++; continue; } // 시작 4수 무작위
      const white = real.turn() === 'w', side = white ? 'w' : 'b';
      g.difficulty = diff[side];
      g.chess = new ctx.Chess(white ? mirrorFen(real.fen()) : real.fen());
      const m = timed(`chess:${diff[side]}`, () => g.getBestMove());
      real.move({ from: white ? mir(m.from) : m.from, to: white ? mir(m.to) : m.to, promotion: m.promotion });
      ply++;
    }
    if (real.in_checkmate()) return real.turn() === 'w' ? 'b' : 'w';
    if (ply >= 200) { // 200수 제한: 기물 점수 3점 이상 앞서면 승리로 판정
      let m = 0; for (const row of real.board()) for (const p of row) if (p) m += (p.color === 'w' ? 1 : -1) * VAL[p.type];
      return m >= 3 ? 'w' : m <= -3 ? 'b' : 'draw';
    }
    return 'draw';
  };
}

// a가 b와 n판(선후 반반) → [승, 무, 패, 선공 승]
function match(play, sides, a, b, n) {
  const res = [0, 0, 0, 0];
  for (let i = 0; i < n; i++) {
    const aFirst = i % 2 === 0, [s1, s2] = sides;
    const r = play(aFirst ? { [s1]: a, [s2]: b } : { [s1]: b, [s2]: a });
    if (r === 'draw') res[1]++; else res[(r === s1) === aFirst ? 0 : 2]++;
    if (r === s1) res[3]++;
  }
  return res;
}

// ── 숫자야구: 혼자 맞히기 평균 시도 횟수, AI끼리 대결(번갈아 부르고, 선공이 맞히면 후공에게 마지막 한 번) ──
function runBaseball(games = 1000) {
  const ctx = vm.createContext({ Math });
  vm.runInContext(strip(read('number-baseball.js')) + '\nglobalThis.__B = BaseballCore;', ctx);
  const B = ctx.__B;
  const solve = (level, digits) => {
    const secret = B.randomCode(digits), history = [];
    for (;;) {
      const guess = timed(`baseball${digits}:${level}`, () => B.aiGuess(level, digits, history));
      const r = B.score(secret, guess);
      history.push({ guess, ...r });
      if (r.strikes === digits) return history.length;
    }
  };
  for (const digits of [3, 4]) {
    for (const level of ['easy', 'normal', 'hard']) {
      let total = 0, worst = 0;
      for (let i = 0; i < games; i++) { const t = solve(level, digits); total += t; worst = Math.max(worst, t); }
      console.log(`baseball  ${digits}자리 ${level.padEnd(6)} 평균 ${(total / games).toFixed(2)}번, 최대 ${worst}번 (${games}판)`);
    }
    const duel = (diff, first) => { // diff = { A, B } → 'A' | 'B' | 'draw'
      const secret = { A: B.randomCode(digits), B: B.randomCode(digits) }, hist = { A: [], B: [] };
      const other = (s) => (s === 'A' ? 'B' : 'A');
      for (let turn = first, final = false; ;) {
        const guess = B.aiGuess(diff[turn], digits, hist[turn]);
        const r = B.score(secret[other(turn)], guess);
        hist[turn].push({ guess, ...r });
        const hit = r.strikes === digits;
        if (final) return hit ? 'draw' : first;
        if (hit && turn === first) final = true;
        else if (hit) return turn;
        turn = other(turn);
      }
    };
    for (const [a, b] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']]) {
      const res = [0, 0, 0];
      for (let i = 0; i < games; i++) {
        const r = duel({ A: a, B: b }, i % 2 ? 'B' : 'A');
        res[r === 'A' ? 0 : r === 'draw' ? 1 : 2]++;
      }
      console.log(`baseball  ${digits}자리 ${a.padEnd(6)} vs ${b.padEnd(6)} ${res[0]}승 ${res[1]}무 ${res[2]}패 (${games}판)`);
    }
  }
}

import { TtakjiCore as T } from '../ttakji-core.mjs';
// 딱지치기: 난이도별 실제 성공률(난수까지 굴려서)과 AI끼리 대결. 규칙은 TtakjiGame.settle과 같다.
function runTtakji(games = 1000, shots = 10000) {
  const hit = (level, k) => { const s = T.aiShot(level, k); return T.resolve(k, s.x, s.y, s.power, Math.random()); };
  for (const level of ['easy', 'normal', 'hard']) {
    let flips = 0;
    for (let i = 0; i < shots; i++) if (hit(level, i)) flips++;
    console.log(`ttakji    ${level.padEnd(6)} 성공률 ${(flips / shots * 100).toFixed(1)}% (${shots}번)`);
  }
  const duel = (diff, first) => { // diff = { A, B } → [승자, 친 횟수]
    const counts = { A: 5, B: 5 }, other = (s) => (s === 'A' ? 'B' : 'A');
    for (let turn = first, k = 0, n = 1; ; k++, n++) {
      if (!hit(diff[turn], k)) { turn = other(turn); continue; }
      counts[other(turn)]--; counts[turn]++;
      if (!counts[other(turn)]) return [turn, n];
    }
  };
  for (const [a, b] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy'], ['normal', 'normal']]) {
    let wins = 0, firstWins = 0, total = 0;
    for (let i = 0; i < games; i++) {
      const first = i % 2 ? 'B' : 'A', [w, n] = duel({ A: a, B: b }, first);
      if (w === 'A') wins++;
      if (w === first) firstWins++;
      total += n;
    }
    console.log(`ttakji    ${a.padEnd(6)} vs ${b.padEnd(6)} ${wins}승 ${games - wins}패 (${games}판, 선공 승 ${firstWins}, 평균 ${(total / games).toFixed(1)}번 침)`);
  }
}

import * as Bowl from '../bowling-core.mjs';
// 볼링: 난이도별 10프레임 점수. 서로 방해할 수 없는 경기라 따로 친 점수를 짝지어 승률을 낸다. 스트라이크 비율은 겨눈 자리에 정확히 보낸 공으로 잰다.
function runBowling(games = 1000, balls = 2000) {
  const down = (pins) => pins.filter((p) => p.down).length;
  const play = (level) => {
    const f = Bowl.newFrames(10);
    for (let i, pins; (i = Bowl.frameNow(f)) >= 0;) {
      pins = Bowl.freshRack(f[i]) ? Bowl.newPins() : pins.filter((p) => !p.down);
      Bowl.roll(timed(`bowling:${level}`, () => Bowl.aim(level, pins)), pins);
      f[i].push(down(pins));
    }
    return { total: Bowl.totals(f).at(-1), strikes: f.flatMap((r) => Bowl.marks(r)).filter((m) => m === 'X').length };
  };
  const res = {};
  for (const level of ['easy', 'normal', 'hard']) {
    const g = res[level] = Array.from({ length: games }, () => play(level)), mean = (k) => g.reduce((a, x) => a + x[k], 0) / games;
    const sorted = g.map((x) => x.total).sort((a, b) => a - b);
    console.log(`bowling   ${level.padEnd(6)} 평균 ${mean('total').toFixed(1)}점, 가운데 80% ${sorted[games * 0.1]}~${sorted[games * 0.9]}점, 최고 ${sorted.at(-1)}점, 스트라이크 ${mean('strikes').toFixed(1)}개 (${games}경기)`);
  }
  for (const [a, b] of [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']]) {
    const r = [0, 0, 0];
    res[a].forEach((x, i) => { const d = x.total - res[b][i].total; r[d > 0 ? 0 : d ? 2 : 1]++; });
    console.log(`bowling   ${a.padEnd(6)} vs ${b.padEnd(6)} ${r[0]}승 ${r[1]}무 ${r[2]}패 (${games}경기)`);
  }
  for (const [label, spin, x] of [['회전 없음', 0, 4], ['왼쪽 회전 80', -0.8, 11]]) {
    const row = [0, 1, 2, 3, 4, 5, 6, 7, 8].map((to) => {
      let strikes = 0, sum = 0;
      for (let i = 0; i < balls; i++) { const pins = Bowl.newPins(); Bowl.roll({ x, to, v: 280, spin }, pins); const n = down(pins); sum += n; strikes += n === 10; }
      return `${to}인치 ${(strikes / balls * 100).toFixed(0)}%/${(sum / balls).toFixed(1)}개`;
    });
    console.log(`bowling   ${label}, 앞핀 가운데에서 벗어난 거리별 스트라이크/평균: ${row.join(', ')} (${balls}번씩)`);
  }
}

const want = process.argv.slice(2);
if (!want.length || want.includes('baseball')) runBaseball();
if (!want.length || want.includes('ttakji')) runTtakji();
if (!want.length || want.includes('bowling')) runBowling();
const games = {
  omok: () => [gomokuGame(load(['script.js'], 'OmokGame'), 15, ['black', 'white'], 'omok'), ['black', 'white'], 20],
  connect4: () => [gomokuGame(load(['connect4.js'], 'Connect4'), 15, ['red', 'yellow'], 'connect4'), ['red', 'yellow'], 20],
  tictactoe: () => [tttGame(load(['tictactoe.js'], 'TicTacToe')), ['X', 'O'], 40],
  ultimate: () => [utttGame(load(['ultimate.js'], 'UltimateTTT')), ['X', 'O'], 20],
  chess: async () => [await chessGame(), ['w', 'b'], 20],
};
const pairs = [['hard', 'normal'], ['normal', 'easy'], ['hard', 'easy']];
for (const name of Object.keys(games)) {
  if (want.length && !want.includes(name)) continue;
  const [play, sides, n] = await games[name]();
  for (const [a, b] of pairs) {
    const [w, d, l, f] = match(play, sides, a, b, n);
    console.log(`${name.padEnd(9)} ${a.padEnd(6)} vs ${b.padEnd(6)} ${w}승 ${d}무 ${l}패 (${n}판, 선공 승 ${f})`);
  }
}
for (const [k, v] of Object.entries(times)) {
  v.sort((x, y) => x - y);
  console.log(`time ${k.padEnd(16)} avg ${(v.reduce((s, x) => s + x, 0) / v.length).toFixed(1)}ms  p95 ${v[Math.floor(v.length * 0.95)].toFixed(0)}ms  max ${v.at(-1).toFixed(0)}ms  (${v.length}수)`);
}

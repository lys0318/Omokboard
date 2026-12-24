import { Chess } from 'chess.js';
import { omokResult } from './omok.mjs';
import { AlkkagiPhysics, BOARD_SIZE, MAX_LAUNCH, MIN_SPEED } from '../alkkagi-core.mjs';
import { TtakjiCore } from '../ttakji-core.mjs';
import * as Bowl from '../bowling-core.mjs';

const grid = (rows, cols = rows) => Array.from({ length: rows }, () => Array(cols).fill(null));
const inside = (x, size) => Number.isInteger(x) && x >= 0 && x < size;
const other = color => color === 'black' ? 'white' : 'black';
const invalid = { error: 'BAD_MOVE' };
const taken = { error: 'CELL_TAKEN' };
const directions = [[1,0],[0,1],[1,1],[1,-1]];

// 판의 정본은 방에 저장된 직전 상태다. 클라이언트에서 받은 상태·승패·차례는 사용하지 않는다.
export function boardMove(id, state, turn, move, pending) {
  if (!move || Array.isArray(move) || typeof move !== 'object') return invalid;
  switch (id) {
    case 'omok':
    case 'connect4': return lineMove(id, state, turn, move);
    case 'tictactoe':
    case 'ultimate': return ticTacToe(id, state, turn, move);
    case 'reversi': return reversi(state, turn, move);
    case 'dots': return dots(state, turn, move.line);
    case 'chess': return chess(state, turn, move);
    case 'ttakji': return hit(state, turn, pending);
    case 'alkkagi': return shot(state, turn, move);
    case 'bowling': return bowl(state, turn, move);
    default: return invalid;
  }
}

const scoreWinner = (black, white) => black === white ? 'draw' : black > white ? 'black' : 'white';

function accepted(turn, move, state, finished = false, next = other(turn), winner = turn) {
  const nextTurn = finished ? turn : next;
  return {
    move: { ...move, by: turn, nextTurn, state, finished },
    result: finished ? { winner, by: turn, row: move.row ?? null, col: move.col ?? null } : null,
  };
}

function lineMove(id, state, turn, move) {
  let { row, col } = move;
  if (row == null && col == null && typeof move.cell === 'string' && /^\d{1,2},\d{1,2}$/.test(move.cell)) {
    [row, col] = move.cell.split(',').map(Number);
  }
  if (!inside(row, 15) || !inside(col, 15)) return invalid;
  const board = state?.board ?? grid(15);
  if (board[row][col]) return taken;
  const omok = id === 'omok';
  const stone = omok ? turn : turn === 'black' ? 'red' : 'yellow';
  board[row][col] = stone;
  const action = { row, col, cell: row + ',' + col };
  const result = omokResult({ row, col, state: { board } }, stone, omok ? 5 : 4);
  const stateAfter = omok ? { board, last: [row, col] } : { board, lastMove: { row, col } };
  const out = accepted(turn, action, stateAfter, !!result);
  if (omok) out.result = result;
  else if (result?.winner === 'draw') out.result.winner = 'draw';
  return out;
}

const triples = [[0,1,2],[3,4,5],[6,7,8],[0,3,6],[1,4,7],[2,5,8],[0,4,8],[2,4,6]];
const wins = (board, mark) => triples.some(line => line.every(i => board[i] === mark));

function ticTacToe(id, state, turn, move) {
  const mark = turn === 'black' ? 'X' : 'O';
  if (id === 'tictactoe') {
    const { cell } = move;
    if (!inside(cell, 9)) return invalid;
    const board = state?.board ?? Array(9).fill(null);
    if (board[cell]) return taken;
    board[cell] = mark;
    return accepted(turn, { cell }, { board }, wins(board, mark) || board.every(Boolean), other(turn), wins(board, mark) ? turn : 'draw');
  }
  const { sb, c } = move;
  const { boards, boardWinner, activeBoard } = state ?? { boards: grid(9), boardWinner: Array(9).fill(null), activeBoard: null };
  if (!inside(sb, 9) || !inside(c, 9) || boardWinner[sb] || (activeBoard != null && activeBoard !== sb)) return invalid;
  if (boards[sb][c]) return taken;
  boards[sb][c] = mark;
  if (wins(boards[sb], mark)) boardWinner[sb] = mark;
  else if (boards[sb].every(Boolean)) boardWinner[sb] = 'draw';
  const finished = wins(boardWinner, mark) || boardWinner.every(Boolean);
  return accepted(turn, { sb, c, cell: sb + '-' + c },
    { boards, boardWinner, activeBoard: finished || boardWinner[c] ? null : c }, finished, other(turn), wins(boardWinner, mark) ? turn : 'draw');
}

function reversi(state, turn, { row, col }) {
  const board = state?.board ?? grid(8);
  if (!state) {
    board[3][3] = board[4][4] = 'white';
    board[3][4] = board[4][3] = 'black';
  }
  if (!inside(row, 8) || !inside(col, 8)) return invalid;
  if (board[row][col]) return taken;
  function flipped(r, c, color) {
    const cells = [];
    for (const [dr, dc] of directions) for (const sign of [-1, 1]) {
      const line = [];
      let i = r + dr * sign, j = c + dc * sign;
      while (board[i]?.[j] === other(color)) {
        line.push([i,j]);
        i += dr * sign;
        j += dc * sign;
      }
      if (board[i]?.[j] === color) cells.push(...line);
    }
    return cells;
  }
  const cells = flipped(row, col, turn);
  if (!cells.length) return invalid;
  board[row][col] = turn;
  for (const [r,c] of cells) board[r][c] = turn;
  const canPlay = color => board.some((line, r) => line.some((v,c) => !v && flipped(r,c,color).length));
  const pass = !canPlay(other(turn));
  const finished = pass && !canPlay(turn);
  const count = color => board.flat().filter(x => x === color).length;
  return accepted(turn, { row, col, cell: row + ',' + col }, { board, lastMove: { r: row, c: col } }, finished, pass ? turn : other(turn),
    finished ? scoreWinner(count('black'), count('white')) : null);
}

function dots(state, turn, line) {
  const { type, r, c } = line ?? {};
  if (type !== 'h' && type !== 'v') return invalid;
  const { hLines, vLines, boxes, scores } = state ?? {
    hLines: grid(6,5), vLines: grid(5,6), boxes: grid(5), scores: { red: 0, blue: 0 },
  };
  const lines = type === 'h' ? hLines : vLines;
  if (!inside(r, lines.length) || !inside(c, lines[0].length)) return invalid;
  if (lines[r][c]) return taken;
  const color = turn === 'black' ? 'red' : 'blue';
  lines[r][c] = color;
  let scored = false;
  for (const [i,j] of [[r,c], type === 'h' ? [r-1,c] : [r,c-1]]) {
    if (!inside(i,5) || !inside(j,5) || boxes[i][j]) continue;
    if (hLines[i][j] && hLines[i+1][j] && vLines[i][j] && vLines[i][j+1]) {
      boxes[i][j] = color;
      scores[color]++;
      scored = true;
    }
  }
  const lastLine = { type, r, c };
  return accepted(turn, { line: lastLine, cell: [type,r,c].join('-') },
    { hLines, vLines, boxes, scores, lastLine }, scores.red + scores.blue === 25, scored ? turn : other(turn), scoreWinner(scores.red, scores.blue));
}

function chess(state, turn, { from, to, promotion }) {
  const square = v => typeof v === 'string' && /^[a-h][1-8]$/.test(v);
  if (!square(from) || !square(to) || (promotion != null && !['q','r','b','n'].includes(promotion))) return invalid;
  const game = new Chess(state?.fen);
  if (game.turn() !== (turn === 'black' ? 'w' : 'b')) return invalid;
  const key = () => game.fen().split(' ').slice(0,4).join(' ');
  const positions = state?.positions ?? [key()];
  const played = game.move({ from, to, promotion });
  if (!played) return invalid;
  const fen = game.fen();
  const current = key();
  positions.push(current);
  const finished = game.game_over() || positions.filter(p => p === current).length >= 3;
  const history = [...(state?.history ?? []), played.san];
  return accepted(turn, { from, to, promotion: played.promotion }, { fen, history, positions, lastMove: { from, to } }, finished,
    other(turn), finished && game.in_checkmate() ? turn : 'draw');
}

function hit(state, turn, pending) {
  if (pending?.type !== 'hit' || pending.by !== turn) return invalid;
  const { x, y, power, roll } = pending;
  const { counts, k, stats = { black: { shots: 0, flips: 0 }, white: { shots: 0, flips: 0 } } } = state;
  const flipped = TtakjiCore.resolve(k, x, y, power, roll);
  stats[turn].shots++;
  if (flipped) {
    counts[turn]++;
    counts[other(turn)]--;
    stats[turn].flips++;
  }
  const won = counts[other(turn)] === 0;
  return accepted(turn, {}, { counts, stats, k: won ? k : k + 1 }, won, flipped ? turn : other(turn));
}

export function initialMarbles(variant = 'classic') {
  const game = Object.assign(new AlkkagiPhysics(), { W: BOARD_SIZE, H: BOARD_SIZE, variant });
  game.setupPieces();
  return { variant, marbles: game.marbles, obstacles: game.obstacles };
}

function shot(state, turn, { marbleIndex, vx, vy }) {
  const game = Object.assign(new AlkkagiPhysics(), { W: BOARD_SIZE, H: BOARD_SIZE }, state ?? initialMarbles());
  if (!inside(marbleIndex, game.marbles.length)) return invalid;
  const m = game.marbles[marbleIndex];
  if (!m.alive || m.color !== (turn === 'black' ? 'red' : 'blue') ||
      !Number.isFinite(vx) || !Number.isFinite(vy) || Math.hypot(vx, vy) <= MIN_SPEED || Math.hypot(vx, vy) > MAX_LAUNCH + 1e-8) return invalid;
  m.vx = vx;
  m.vy = vy;
  for (let step = 0; step < 500; step++) {
    game.update();
    if (game.marbles.some(p => p.alive && (Math.abs(p.vx) > MIN_SPEED || Math.abs(p.vy) > MIN_SPEED))) continue;
    for (const p of game.marbles) p.vx = p.vy = 0;
    const finished = ['red','blue'].some(color => !game.marbles.some(p => p.alive && p.color === color));
    return accepted(turn, { marbleIndex, vx, vy },
      { marbles: game.marbles, obstacles: game.obstacles, variant: game.variant }, finished, other(turn),
      game.marbles.some(p => p.alive && p.color === 'blue') ? 'white' : 'black');
  }
  return invalid;
}

export const initialBowling = (frames, extreme = false) => ({
  frames, extreme, conds: extreme ? Bowl.newConds(frames) : null, black: { f: Bowl.newFrames(frames), splits: [] }, white: { f: Bowl.newFrames(frames), splits: [] }, pins: Bowl.newPins(),
});

// 던진 값만 받아 핀을 넘어뜨린다. 두 브라우저도 같은 핀에 같은 계산을 하므로 같은 장면이 나온다
function bowl(state, turn, { x, to, v, spin }) {
  if (![x, to, v, spin].every(Number.isFinite) || Math.abs(x) > Bowl.SIDE || v < Bowl.VMIN || v > Bowl.VMAX || Math.abs(spin) > 1) return invalid;
  const me = state[turn], foe = state[other(turn)];
  Bowl.roll({ x, to, v, spin }, state.pins, state.conds?.[Bowl.frameNow(me.f)]);
  const { done } = Bowl.record(me, state.pins);
  const finished = Bowl.frameNow(me.f) < 0 && Bowl.frameNow(foe.f) < 0;
  const pins = done || Bowl.freshRack(me.f[Bowl.frameNow(me.f)]) ? Bowl.newPins() : state.pins.filter(p => !p.down);
  const [mine, theirs] = [me, foe].map(p => Bowl.totals(p.f).at(-1));
  return accepted(turn, { x, to, v, spin }, { ...state, pins }, finished, done ? other(turn) : turn,
    mine === theirs ? 'draw' : mine > theirs ? turn : other(turn));
}

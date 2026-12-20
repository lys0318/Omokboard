import { describe, expect, it } from 'vitest';
import { boardMove, initialMarbles } from '../worker/board-moves.mjs';
import { play } from '../worker/yut.mjs';

describe('서버가 계산한 판과 차례', () => {
  it('사목은 서버에 실제 네 알이 이어져야 끝난다', () => {
    let state;
    for (let col = 0; col < 4; col++) {
      const out = boardMove('connect4', state, 'black', { row: 0, col, finished: true });
      state = out.move.state;
      expect(out.move.finished).toBe(col === 3);
      expect(out.move.state.lastMove).toEqual({ row: 0, col });
      if (col === 3) expect(out.result.winner).toBe('black');
      if (col < 3) state = boardMove('connect4', state, 'white', { row: 1, col }).move.state;
    }
    expect(state.board[0].slice(0, 4)).toEqual(Array(4).fill('red'));
  });

  it('틱택토에서 같은 칸과 얼티메이트의 다른 구역은 선택할 수 없다', () => {
    const first = boardMove('tictactoe', null, 'black', { cell: 0 });
    expect(boardMove('tictactoe', first.move.state, 'white', { cell: 0 }).error).toBe('CELL_TAKEN');
    const { move } = boardMove('ultimate', null, 'black', { sb: 0, c: 4 });
    expect(boardMove('ultimate', move.state, 'white', { sb: 0, c: 3 }).error).toBe('BAD_MOVE');
    expect(boardMove('ultimate', move.state, 'white', { sb: 4, c: 3 }).move.state.activeBoard).toBe(3);
  });

  it('리버시는 뒤집을 수 있는 돌이 있어야 한다', () => {
    expect(boardMove('reversi', null, 'black', { row: 0, col: 0 }).error).toBe('BAD_MOVE');
    const { move } = boardMove('reversi', null, 'black', { row: 2, col: 3 });
    expect(move.state.board[3][3]).toBe('black');
    expect(move.state.lastMove).toEqual({ r: 2, c: 3 });
    expect(move.nextTurn).toBe('white');
  });

  it('점잇기에서 상자를 완성한 사람에게 점수와 차례를 준다', () => {
    let move;
    for (const [type, r, c] of [['h',0,0], ['h',1,0], ['v',0,0], ['v',0,1]]) {
      move = boardMove('dots', move?.state, move?.nextTurn ?? 'black', { line: { type, r, c } }).move;
    }
    expect(move.state.lastLine).toEqual({ type: 'v', r: 0, c: 1 });
    expect(move.state.scores).toEqual({ red: 0, blue: 1 });
    expect(move.nextTurn).toBe('white');
  });

  it('체스 불법 이동을 거절하고 같은 국면이 세 번이면 끝낸다', () => {
    expect(boardMove('chess', null, 'black', { from: 'e2', to: 'e5' }).error).toBe('BAD_MOVE');
    let move;
    const cycle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
    for (const step of [...cycle, ...cycle]) {
      const out = boardMove('chess', move?.state, move?.nextTurn ?? 'black', { from: step.slice(0,2), to: step.slice(2) });
      move = out.move;
      if (move.finished) expect(out.result.winner).toBe('draw');
      expect(move.finished).toBe(move.state.history.length === 8);
      expect(move.state.lastMove).toEqual({ from: step.slice(0,2), to: step.slice(2) });
    }
  });

  it('알까기는 본인 구슬과 발사 속도를 검사하고 장애물도 보존한다', () => {
    const state = initialMarbles('extreme');
    const shot = { marbleIndex: 0, vx: 12, vy: 0 };
    for (const change of [{ marbleIndex: 1 }, { marbleIndex: -1 }, { vx: 22 }, { vx: 0 }]) {
      expect(boardMove('alkkagi', state, 'black', { ...shot, ...change }).error).toBe('BAD_MOVE');
    }
    const x = state.marbles[0].x;
    const { move } = boardMove('alkkagi', state, 'black', shot);
    expect(move.state.marbles[0].x).not.toBe(x);
    expect(move.state.obstacles).toHaveLength(3);
  });

  it('딱지치기는 서버가 기록한 타격만 반영한다', () => {
    const state = { counts: { black: 5, white: 5 }, k: 0 };
    expect(boardMove('ttakji', state, 'black', {}).error).toBe('BAD_MOVE');
    const pending = { type: 'hit', by: 'black', power: 0.1, x: 200, y: 200, roll: 0.9 };
    const { move } = boardMove('ttakji', state, 'black', { finished: true }, pending);
    expect(move.state.counts).toEqual({ black: 5, white: 5 });
    expect(move.state.k).toBe(1);
    expect(move.nextTurn).toBe('white');
  });

  it('도깨비 윷은 뽑은 카드의 대상과 추가 던지기를 검증한다', () => {
    const players = { black: {}, white: {} };
    const state = { rule: 'dokkaebi', nodes: [1], results: [{ v: 1 }], canThrow: true };
    const next = play(state, 'black', { tokenIndex: 0, value: 1 }, null, null, players).move.state;
    expect(next.pouch).toBe(1);
    expect(play(next, 'black', { choice: 1 }, null, { card: 'trap' }, players).error).toBe('BAD_MOVE');
    const { move } = play(next, 'black', {}, null, { card: 'dud' }, players);
    expect(move.state.pouch).toBeNull();
    expect(move.nextTurn).toBe('black');
    expect(move.state.canThrow).toBe(true);
  });
});

import { describe, it, expect } from 'vitest';
import * as Y from '../worker/yut.mjs';

const P = { black: {}, white: null, green: {}, yellow: null };

describe('윷놀이 좌석 계산', () => {
  it('활성 자리는 좌석 순서대로 값이 있는 자리만', () => {
    expect(Y.activeSeats(P)).toEqual(['black', 'green']);
  });

  it('다음 차례는 빈자리를 건너뛰고 돈다', () => {
    expect(Y.nextActive(P, 'black')).toBe('green');
    expect(Y.nextActive(P, 'green')).toBe('black');
    expect(Y.nextActive(P, 'white')).toBe('green'); // 빠진 자리에서도 다음 사람을 찾는다
    expect(Y.nextActive({ black: {}, white: null, green: null, yellow: null }, 'black')).toBe('black');
    expect(Y.nextActive({ black: null, white: null, green: null, yellow: null }, 'black')).toBeNull();
  });

  it('방장은 연결된 첫 자리', () => {
    expect(Y.hostOf({ black: null, white: {}, green: {}, yellow: null })).toBe('white');
    expect(Y.hostOf({ black: { connected: false }, white: { connected: true }, green: null, yellow: null })).toBe('white');
    expect(Y.hostOf({ black: { connected: false }, white: null, green: null, yellow: null })).toBe('black');
    expect(Y.hostOf({ black: null, white: null, green: null, yellow: null })).toBeNull();
  });

  it('자리를 빼면 seats에서 빠지고, 차례가 바뀌었으면 던진 결과도 지운다', () => {
    const s = { seats: ['black', 'white', 'green'], results: [{ v: 3 }], canThrow: false, phase: 'selectToken' };
    const turned = Y.dropSeat(s, 'white', true);
    expect(turned.seats).toEqual(['black', 'green']);
    expect(turned.results).toEqual([]);
    expect(turned.canThrow).toBe(true);
    expect(turned.phase).toBe('throw');
    const kept = Y.dropSeat(s, 'white', false);
    expect(kept.seats).toEqual(['black', 'green']);
    expect(kept.results).toEqual([{ v: 3 }]);
    expect(s.seats).toEqual(['black', 'white', 'green']); // 입력은 그대로
    expect(Y.dropSeat(null, 'white', true)).toBeNull();
  });

  it('주머니를 연 사람이 나가면 주머니도 닫는다(다음 사람이 새로고침해도 남의 주머니가 열리지 않게)', () => {
    const s = { seats: ['black', 'white', 'green'], pouch: 9, phase: 'pouch' };
    expect(Y.dropSeat(s, 'white', true).pouch).toBeNull();
    expect(Y.dropSeat(s, 'green', false).pouch).toBe(9);
  });

  it('다음 차례 검사: 없는 자리는 오류, 빈자리는 다음 사람, seats는 서버가 덮어쓴다', () => {
    expect(Y.sanitizeMove(P, { nextTurn: 'purple' })).toEqual({ error: 'BAD_TURN' });
    const r = Y.sanitizeMove(P, { nextTurn: 'yellow', state: { seats: ['black', 'white', 'green'], t: 1 } });
    expect(r.nextTurn).toBe('black');
    expect(r.state).toEqual({ seats: ['black', 'green'], t: 1 });
    expect(Y.sanitizeMove(P, { nextTurn: 'green' }).nextTurn).toBe('green');
  });

  it('방 상태: 규칙은 dokkaebi 아니면 basic', () => {
    expect(Y.lobbyState('dokkaebi')).toEqual({ rule: 'dokkaebi' });
    expect(Y.lobbyState('x')).toEqual({ rule: 'basic' });
    expect(Y.gameState('basic', ['black', 'white'], Math.random)).toEqual({ rule: 'basic', seats: ['black', 'white'] });
    expect(Y.emptyPlayers('t')).toEqual({ black: { token: 't', connected: false }, white: null, green: null, yellow: null });
  });
});

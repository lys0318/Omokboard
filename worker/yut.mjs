// 윷놀이 4인 방의 좌석 계산(순수 함수). 저장·전송은 yut-room.js가 한다.
// 좌석 이름은 기존 2인 방의 black/white를 살리고 뒤에 두 자리를 덧붙였다.
// 엔진 키 p1~p4(빨강·파랑·초록·노랑)에 순서대로 대응한다.

import * as Dk from '../yut-dokkaebi.mjs';

export const GAME_ID = 'yut';
export const SEATS = ['black', 'white', 'green', 'yellow'];
export const MIN_PLAYERS = 2;

export const emptyPlayers = (hostToken) => ({
  black: { token: hostToken, connected: false }, white: null, green: null, yellow: null,
});

export const activeSeats = (players) => SEATS.filter((s) => players?.[s]);

// 로비에서 방장이 끊기면 다음으로 연결된 사람이 방장이 된다.
export function hostOf(players) {
  const active = activeSeats(players);
  return active.find((s) => players[s].connected !== false) ?? active[0] ?? null;
}

// seat 다음의 첫 활성 자리(seat 자신이 빠진 자리여도 된다).
export function nextActive(players, seat) {
  const i = SEATS.indexOf(seat);
  for (let k = 1; k <= SEATS.length; k++) {
    const s = SEATS[(i + k) % SEATS.length];
    if (players?.[s]) return s;
  }
  return null;
}

export const lobbyState = (rule) => ({ rule: rule === 'dokkaebi' ? 'dokkaebi' : 'basic' });

// 판 시작·재대결 상태. 도깨비 윷이면 도깨비 칸(5~6개)을 판마다 새로 뽑는다. rand: [0,1)을 주는 함수.
export function gameState(rule, seats, rand) {
  const s = { ...lobbyState(rule), seats: [...seats] };
  if (s.rule === 'dokkaebi') s.nodes = Dk.placeDokkaebi(rand);
  return s;
}

// 빠진 자리를 판 상태에서 뺀다. 차례가 그 사람에게서 넘어갔으면 던져 둔 결과도 지운다.
export function dropSeat(state, seat, turnChanged) {
  if (!state) return null;
  const next = { ...state, seats: (state.seats ?? []).filter((s) => s !== seat) };
  if (turnChanged) Object.assign(next, { results: [], canThrow: true, phase: 'throw', pouch: null });
  return next;
}

// 브라우저가 보낸 다음 차례·상태를 서버 기준으로 바로잡는다.
// 나간 사람에게 차례를 넘기려 하면(나감과 수가 엇갈린 경우) 그다음 사람으로 넘긴다.
export function sanitizeMove(players, move) {
  let nextTurn = move?.nextTurn;
  if (!SEATS.includes(nextTurn)) return { error: 'BAD_TURN' };
  if (!players?.[nextTurn]) nextTurn = nextActive(players, nextTurn);
  const state = move.state && typeof move.state === 'object'
    ? { ...move.state, seats: activeSeats(players) } : move.state;
  return { nextTurn, state };
}

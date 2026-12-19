import { YutRules, YUT_FINISH, YUT_KEYS, YUT_SEAT, YUT_KEY_OF, yutFreshPlayer } from '../yut-rules.mjs';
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

// 차례와 던진 결과는 서버에서만 정한다. 클라이언트는 움직일 말·사용할 값·카드 대상만 고른다.
export const canThrow = state => state?.pouch == null && state?.canThrow !== false;

export function play(state, turn, move, pending, held, players) {
  if (!move || typeof move !== 'object') return { error: 'BAD_MOVE' };
  const seats = activeSeats(players);
  const current = YUT_KEY_OF[turn];
  const game = Object.assign(new YutRules(), {
    rule: state.rule, nodes: state.nodes ?? [], current, order: seats.map(s => YUT_KEY_OF[s]),
    players: state.players ?? Object.fromEntries(YUT_KEYS.map(k => [k, yutFreshPlayer()])),
    canThrow: state.canThrow !== false, traps: state.traps ?? [], results: state.results ?? [],
  });
  const me = game.players[current];
  let pouch = null;
  const bad = { error: 'BAD_MOVE' };
  if (pending) {
    const roll = pending.type === 'throw' ? game.rollYut(pending.sticks) : pending.result;
    if (roll) game.results.push(roll);
    game.canThrow = roll?.v === 4 || roll?.v === 5;
  } else if (state.pouch != null) {
    if (!held || !game.tokensAt(current, state.pouch).length) return bad;
    const choice = move.choice ?? null;
    const spots = held.card === 'swap' ? game.swapTargets(current, state.pouch)
      : ['trap','trapStrong'].includes(held.card) ? game.trapSpots() : [];
    if (choice !== null && !spots.includes(choice)) return bad;
    game.applyCard(held.card, current, state.pouch, choice);
  } else {
    const { tokenIndex, value } = move;
    const idx = game.results.findIndex(r => r.v === value);
    if (!Number.isInteger(tokenIndex) || tokenIndex < 0 || tokenIndex >= 4 || idx < 0) return bad;
    const from = me.tokens[tokenIndex];
    if (from === YUT_FINISH || !game.travel(from, value).legal) return bad;
    game.results.splice(idx, 1);
    const step = game.executeMove(current, tokenIndex, value);
    if (step.captured) game.canThrow = true;
    if (step.dokkaebi) pouch = step.dest;
  }
  const finished = me.done >= 4;
  // 남은 결과로 옮길 말이 없으면 버리고 차례를 넘긴다(던진 직후든, 말을 옮겨 빽도만 남았든)
  if (pouch == null && !game.canThrow && !game.hasAnyMove()) game.results = [];
  if (!finished && pouch == null && !game.results.length && !game.canThrow) {
    game.current = game.nextPlayer(current);
    game.players[game.current].shieldNode = null;
    game.canThrow = true;
  }
  const nextTurn = YUT_SEAT[game.current];
  const next = {
    rule: game.rule, nodes: game.nodes, seats, players: game.players, traps: game.traps, trapHit: game.trapHit ?? null,
    turn: nextTurn, pouch, results: game.results, canThrow: game.canThrow,
    phase: pouch != null ? 'pouch' : game.results.length ? 'selectToken' : 'throw',
  };
  return { move: { by: turn, state: next, nextTurn, finished }, result: finished ? { winner: turn } : null };
}

import { matchesToken } from './guards.mjs';
// 윷놀이 방(2~4명) 처리. room.js가 게임이 yut일 때만 여기로 넘긴다.
// 다른 게임의 2인 방은 room.js의 기존 경로를 그대로 쓴다.
// 2인 방과 다른 점: 방장이 '시작'을 눌러야 시작하고, 시작한 방엔 새로 못 들어오며,
// 판 중에 나간 사람은 자리만 빼고 남은 사람끼리 계속한다.
import * as Y from './yut.mjs';
import * as Dk from '../yut-dokkaebi.mjs';
import { GRACE_MS, activity } from './room.js';

const rand = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;

// 알람은 DO당 하나라 자리별 유예 마감 중 가장 이른 것을 방 graceDeadline으로 둔다.
export function earliestGrace(players) {
  const ds = Y.activeSeats(players).map((s) => players[s].graceDeadline).filter((d) => d != null);
  return ds.length ? Math.min(...ds) : null;
}

const lobbyMsg = (players) => ({ type: 'lobby', seats: Y.activeSeats(players), host: Y.hostOf(players) });

function sendOthers(room, ws, obj) {
  for (const other of room.ctx.getWebSockets()) if (other !== ws) room.send(other, obj);
}

export async function join(room, ws, token) {
  const result = await room.ctx.blockConcurrencyWhile(async () => {
    const r = await room.ctx.storage.get(['status', 'turn', 'seq', 'state', 'players', 'result', 'pending', 'rematchReady']);
    const players = r.get('players');
    const status = r.get('status');

    // 1) 토큰이 맞으면 원래 자리로 복귀, 2) 로비면 첫 빈자리, 3) 시작한 방엔 못 들어온다
    let color = Y.SEATS.find((s) => matchesToken(players[s]?.token, token)) ?? null;
    if (token && !color) return { error: 'INVALID_TOKEN' };
    if (!color) {
      if (status !== 'waiting') return { error: 'ALREADY_STARTED' };
      color = Y.SEATS.find((s) => !players[s]) ?? null;
      if (!color) return { error: 'ROOM_FULL' };
    }
    const seatToken = players[color]?.token ?? crypto.randomUUID();
    players[color] = { token: seatToken, connected: true }; // 돌아왔으니 이 자리 유예 해제

    // 로비·끝난 판은 상태 그대로. 진행 중이면 모두 연결돼 있을 때만 playing.
    const allIn = Y.activeSeats(players).every((s) => players[s].connected);
    const next = status === 'playing' || status === 'paused' ? (allIn ? 'playing' : 'paused') : status;
    await room.ctx.storage.put({
      players,
      status: next,
      graceDeadline: earliestGrace(players),
      ...activity(),
    });
    return {
      color, seatToken, status: next, wasPaused: status === 'paused',
      state: r.get('state'), seq: r.get('seq'), turn: r.get('turn'),
      seats: Y.activeSeats(players), host: Y.hostOf(players),
      endsAt: earliestGrace(players), pending: r.get('pending'), result: r.get('result'), rematchReady: r.get('rematchReady'),
    };
  });

  if (result.error) {
    room.send(ws, { type: 'error', code: result.error });
    ws.close(1008, result.error);
    return;
  }
  const { color, seatToken, status, wasPaused, state, seq, turn, seats, host } = result;

  // 같은 좌석에 이미 붙어 있는 소켓은 닫는다. 나중 연결이 이긴다.
  for (const other of room.ctx.getWebSockets()) {
    if (other === ws) continue;
    const att = other.deserializeAttachment();
    if (att?.color === color) { other.serializeAttachment(null); other.close(1000, 'REPLACED'); }
  }
  ws.serializeAttachment({ color, yut: true });

  await room.rescheduleAlarm();
  if (wasPaused) sendOthers(room, ws, { type: 'opponent', event: 'reconnected', seat: color });

  room.send(ws, { type: 'joined', color, token: seatToken, status, state, seq, turn, seats, host,
    endsAt: result.endsAt, pending: result.pending, result: result.result, rematchReady: result.rematchReady });

  // 로비면 나머지에게 참가자 목록을, 멈춘 판이 다시 굴러가면 시작을 알린다.
  if (status === 'waiting') sendOthers(room, ws, { type: 'lobby', seats, host });
  else if (wasPaused) sendOthers(room, ws, { type: 'status', status, endsAt: result.endsAt, state, seq, turn, pending: result.pending });
}

// 방장만, 로비에서, 연결된 사람이 2명 이상일 때. 시작하면서 끊긴 로비 자리는 비운다.
export async function start(room, ws) {
  const { color } = ws.deserializeAttachment() ?? {};
  const out = await room.ctx.blockConcurrencyWhile(async () => {
    const r = await room.ctx.storage.get(['status', 'players', 'rule', 'seq', 'turn', 'state']);
    const players = r.get('players');
    const reject = (reason) => ({
      self: { type: 'rejected', reason, state: r.get('state'), seq: r.get('seq') ?? 0, turn: r.get('turn') },
    });
    if (r.get('status') !== 'waiting') return reject('NOT_WAITING');
    if (Y.hostOf(players) !== color) return reject('NOT_HOST');
    const active = Y.activeSeats(players);
    if (active.filter((s) => players[s].connected).length < Y.MIN_PLAYERS) return reject('NEED_PLAYERS');

    for (const s of active) if (!players[s].connected) players[s] = null;
    const seats = Y.activeSeats(players);
    const first = seats[0];
    const state = Y.gameState(r.get('rule'), seats, rand);
    await room.ctx.storage.put({
      players, status: 'playing', turn: first, first, seq: 0, state, heldCard: null,
      rematchReady: {}, graceDeadline: null, result: null, pending: null, ...activity(),
    });
    return { all: { type: 'start', turn: first, seats, state } };
  });
  if (out.self) room.send(ws, out.self);
  else room.broadcast(out.all);
  await room.rescheduleAlarm();
}

export async function close(room, ws) {
  const { color } = ws.deserializeAttachment() ?? {};
  if (!color) return;
  // 같은 좌석에 살아 있는 다른 소켓이 있으면 교체된 옛 소켓의 close다.
  for (const other of room.ctx.getWebSockets()) {
    if (other === ws) continue;
    const att = other.deserializeAttachment();
    if (att && att.color === color) return;
  }

  const r = await room.ctx.storage.get(['players', 'status']);
  const players = r.get('players');
  if (!players?.[color]) return;
  players[color].connected = false;
  // 끝난 판은 유예할 게 없다(마감을 남기면 알람이 지난 시각으로 계속 깨어난다).
  if (r.get('status') === 'finished') { await room.ctx.storage.put({ players }); return; }
  players[color].graceDeadline = Date.now() + GRACE_MS;

  if (r.get('status') === 'waiting') {
    await room.ctx.storage.put({ players, graceDeadline: earliestGrace(players) });
    await room.rescheduleAlarm();
    room.broadcast(lobbyMsg(players));
    return;
  }

  // 시작한 판: 유예 동안 멈춘다. 유예가 지나면 expireSeats가 이 자리를 뺀다.
  await room.ctx.storage.put({ players, status: 'paused', graceDeadline: earliestGrace(players) });
  await room.rescheduleAlarm();
  room.broadcast({ type: 'opponent', event: 'left', seat: color });
  room.broadcast({ type: 'status', status: 'paused', endsAt: earliestGrace(players) });
}

// ─── 판 중 나감·유예 만료·재대결 ─────────────────────────────
const KEYS = ['players', 'status', 'turn', 'seq', 'state', 'rule', 'first', 'rematchReady', 'heldCard', 'result', 'pending'];

async function load(room) {
  const r = await room.ctx.storage.get(KEYS);
  return Object.fromEntries(KEYS.map((k) => [k, r.get(k)]));
}

async function save(room, r) {
  await room.ctx.storage.put({
    players: r.players, status: r.status, turn: r.turn, seq: r.seq ?? 0, state: r.state,
    first: r.first ?? null, rematchReady: r.rematchReady ?? {}, heldCard: r.heldCard ?? null,
    graceDeadline: r.status === 'finished' ? null : earliestGrace(r.players), result: r.result ?? null, pending: r.pending ?? null, ...activity(),
  });
}

const statusOf = (players) =>
  (Y.activeSeats(players).every((s) => players[s].connected) ? 'playing' : 'paused');

// 남은 모두가 준비됐으면 새 판. 선공은 지난 선공의 다음 사람.
function startRematch(r) {
  const first = Y.nextActive(r.players, r.first ?? r.turn);
  for (const seat of Y.activeSeats(r.players)) {
    if (!r.players[seat].connected) r.players[seat].graceDeadline = Date.now() + GRACE_MS;
  }
  Object.assign(r, {
    first, turn: first, seq: 0, rematchReady: {}, status: statusOf(r.players), heldCard: null, result: null, pending: null,
    state: Y.gameState(r.rule, Y.activeSeats(r.players), rand),
  });
  return { type: 'rematch_start', turn: first, state: r.state, status: r.status, endsAt: earliestGrace(r.players) };
}

const readyAll = (r) => {
  const ready = r.rematchReady ?? {};
  return Object.keys(ready).length > 0 && Y.activeSeats(r.players).every((s) => ready[s]);
};

// 판 중에 한 자리를 뺀다. r를 바꾸고, 보낼 메시지를 준다. 2명 미만이 남으면 onFew가 끝을 정한다.
function removeSeat(r, seat, onFew) {
  r.players[seat] = null;
  const turnChanged = r.turn === seat;
  if (turnChanged) { r.turn = Y.nextActive(r.players, seat); r.pending = null; }
  // 종료 판은 승자가 나가도 완주 기록을 복원할 수 있어야 한다.
  if (!r.result) r.state = Y.dropSeat(r.state, seat, turnChanged);
  r.rematchReady = { ...(r.rematchReady ?? {}) };
  delete r.rematchReady[seat];
  if (Y.activeSeats(r.players).length < Y.MIN_PLAYERS) return onFew(r);
  const paused = r.status === 'paused';
  r.status = r.result ? 'finished' : statusOf(r.players);
  const out = [{ type: 'removed', seat, turn: r.turn, seq: r.seq ?? 0 }];
  if (readyAll(r)) out.push(startRematch(r));
  else if (paused) out.push({ type: 'status', status: r.status, endsAt: earliestGrace(r.players), state: r.state, turn: r.turn, seq: r.seq, pending: r.pending });
  return out;
}

// '나가기'로 혼자 남으면 같은 방 코드의 로비로 돌아가 새 사람을 받는다(2인 방과 같다).
function toLobby(r) {
  Object.assign(r, {
    status: 'waiting', seq: 0, state: Y.lobbyState(r.rule), rematchReady: {}, first: null, heldCard: null, result: null, pending: null,
    turn: Y.hostOf(r.players) ?? 'black',
  });
  return [{ type: 'status', status: 'waiting', reason: 'OPPONENT_LEFT_ROOM' }, lobbyMsg(r.players)];
}

// 유예가 끝나 혼자 남으면 판을 끝낸다(2인 방과 같다).
function toFinished(r) {
  r.status = 'finished';
  return [{ type: 'status', status: 'finished', reason: 'OPPONENT_LEFT' }];
}

export async function leave(room, ws) {
  const { color } = ws.deserializeAttachment() ?? {};
  if (!color) return;
  ws.serializeAttachment(null);
  const msgs = await room.ctx.blockConcurrencyWhile(async () => {
    const r = await load(room);
    if (!r.players?.[color]) return [];
    let out;
    if (r.status === 'waiting') { r.players[color] = null; out = [lobbyMsg(r.players)]; }
    else out = removeSeat(r, color, toLobby);
    await save(room, r);
    return out;
  });
  for (const m of msgs) sendOthers(room, ws, m);
  await room.rescheduleAlarm();
  ws.close(1000, 'LEFT'); // 클라이언트가 이 사유를 보면 재접속을 시도하지 않는다
}

// 알람: 유예가 지난 자리를 뺀다(로비면 자리만 비운다). 방 만료는 room.js 공통 코드가 한다.
export async function expireSeats(room, now) {
  const msgs = await room.ctx.blockConcurrencyWhile(async () => {
    const r = await load(room);
    if (!r.players) return [];
    if (r.status === 'finished') { await room.ctx.storage.put({ graceDeadline: null }); return []; }
    const due = Y.activeSeats(r.players).filter((s) =>
      !r.players[s].connected && r.players[s].graceDeadline != null && r.players[s].graceDeadline <= now);
    if (!due.length) return [];
    const out = [];
    for (const s of due) {
      if (r.status === 'finished') break;
      if (r.status === 'waiting') r.players[s] = null;
      else out.push(...removeSeat(r, s, toFinished));
    }
    if (r.status === 'waiting') out.push(lobbyMsg(r.players));
    await save(room, r);
    return out;
  });
  for (const m of msgs) room.broadcast(m);
}

export async function rematch(room, ws) {
  const { color } = ws.deserializeAttachment() ?? {};
  if (!color) return;
  const started = await room.ctx.blockConcurrencyWhile(async () => {
    const r = await load(room);
    if (!r.players?.[color] || (r.status !== 'playing' && !r.result)) return false;
    r.rematchReady = { ...(r.rematchReady ?? {}), [color]: true };
    const msg = readyAll(r) ? startRematch(r) : null;
    await save(room, r);
    return msg;
  });
  if (started === false) return;
  await room.rescheduleAlarm();
  if (started) { room.broadcast(started); return; }
  sendOthers(room, ws, { type: 'rematch_wait', color });
}

// ─── 도깨비 윷: 멍석 튕기기·도깨비 주머니 ───────────────────────
// 둘 다 차례를 넘기지 않고 seq만 올린다(onThrow와 같다). 난수는 서버가 뽑는다.
async function dokkaebiTurn(room, ws, msg, check) {
  const { color } = ws.deserializeAttachment() ?? {};
  const r = await room.ctx.storage.get(['turn', 'seq', 'state', 'rule', 'status', 'pending']);
  const seq = r.get('seq') ?? 0, turn = r.get('turn');
  const reject = (reason) => room.send(ws, { type: 'rejected', reason, state: r.get('state'), seq, turn });
  if (!color || r.get('status') !== 'playing') return reject('NOT_PLAYING');
  if (r.get('rule') !== 'dokkaebi') return reject('NOT_DOKKAEBI');
  if (msg.seq !== seq + 1) return reject('SEQ_MISMATCH');
  if (color !== turn) return reject('NOT_YOUR_TURN');
  const state = r.get('state');
  if (r.get('pending') || (msg.type === 'draw' ? state?.pouch == null : !Y.canThrow(state))) return reject('BAD_PHASE');
  const fail = check?.();
  if (fail) return reject(fail);
  return { seq: seq + 1, turn };
}

export async function flick(room, ws, msg) {
  const ok = await dokkaebiTurn(room, ws, msg, () => (Dk.isValidFlick(msg.vx, msg.vy) ? null : 'BAD_FLICK'));
  if (!ok) return;
  const { vx, vy } = Dk.wobble(msg.vx, msg.vy, rand(), rand());
  const pending = { type: 'flick', vx, vy, result: Dk.simulate(vx, vy).result, ...ok };
  await room.ctx.storage.put({ seq: ok.seq, pending, ...activity() });
  room.broadcast(pending);
  await room.rescheduleAlarm();
}

export async function draw(room, ws, msg) {
  const ok = await dokkaebiTurn(room, ws, msg);
  if (!ok) return;
  // 판이 움직이지 않았는데 또 열면(새로고침 등) 같은 주머니다: 같은 카드를 다시 준다(다시 뽑기 방지)
  const held = await room.ctx.storage.get('heldCard');
  const card = held && held.seq === ok.seq - 1 ? held.card : Dk.drawCard(rand());
  await room.ctx.storage.put({ seq: ok.seq, heldCard: { seq: ok.seq, card }, pending: null, ...activity() });
  room.broadcast({ type: 'card', card, ...ok });
  await room.rescheduleAlarm();
}
